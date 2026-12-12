import passport from "passport";
import { Strategy as LocalStrategy } from "passport-local";
import bcrypt from "bcrypt";
import session from "express-session";
import type { Express, RequestHandler } from "express";
import connectPg from "connect-pg-simple";
import { randomUUID, randomBytes, createHash } from "crypto";
import { storage } from "./storage";
import { db } from "./db";
import { magicLoginLinks } from "@shared/schema";
import { isExternalAgencyRead, isExternalAgencyUpload } from "@shared/externalAgency";

function externalAgencyDocumentRequest(req: any, role?: string): boolean {
  return role === "external_agency" &&
    ((req.method === "GET" && isExternalAgencyRead(req.path)) ||
      isExternalAgencyUpload(req.method, req.path));
}
import { sendPasswordResetEmail, sendVerificationEmail, sendInvitationEmail, sendMagicSignInEmail, getBaseUrl } from "./email";

export function getSession() {
  const sessionTtl = 30 * 24 * 60 * 60 * 1000; // 30 days
  const pgStore = connectPg(session);
  const sessionStore = new pgStore({
    conString: process.env.DATABASE_URL,
    createTableIfMissing: true,
    ttl: sessionTtl / 1000,
    tableName: "sessions",
    pruneSessionInterval: 60 * 15,
  });

  return session({
    secret: process.env.SESSION_SECRET!,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      // In test environments supertest uses plain HTTP, so cookies must not be
      // flagged secure or they are never echoed back on subsequent requests.
      secure: process.env.NODE_ENV !== "test",
      sameSite: "lax" as const,
      maxAge: sessionTtl,
      path: "/",
    },
  });
}

async function assignDefaultRole(userId: string, email: string) {
  try {
    const existingRole = await storage.getUserRole(userId);
    if (existingRole) return;

    const managerProjects = await storage.getManagerProjectsByEmail(email);
    if (managerProjects.length > 0) {
      await storage.createUserRole({ userId, role: "project_manager", isActive: true, assignedBy: userId });
      for (const mp of managerProjects) {
        try {
          await storage.assignUserToProject({ userId, projectId: mp.projectId, assignedBy: userId });
        } catch {}
      }
    } else {
      // Designer allowlist retired — default new standalone users to client
      await storage.createUserRole({ userId, role: "client", isActive: true, assignedBy: userId });
    }
  } catch (err) {
    console.error("[AUTH] Error assigning default role:", err);
  }
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 50) || "workspace";
}

const magicLinkRequestCooldown = new Map<string, number>();

export async function setupAuth(app: Express) {
  app.set("trust proxy", 1);
  app.use(getSession());
  app.use(passport.initialize());
  app.use(passport.session());

  passport.use(
    new LocalStrategy(
      { usernameField: "email", passwordField: "password" },
      async (email, password, done) => {
        try {
          const user = await storage.getUserByEmail(email.toLowerCase().trim());
          if (!user) {
            return done(null, false, { message: "No account found with that email." });
          }
          if (!user.passwordHash) {
            return done(null, false, {
              message:
                "This account has no password set. Use \"Forgot password?\" to set one.",
            });
          }
          const isValid = await bcrypt.compare(password, user.passwordHash);
          if (!isValid) {
            return done(null, false, { message: "Incorrect password." });
          }
          // Enforce email verification for accounts registered via the new sign-up flow
          // (existing pre-migration accounts have no emailVerificationToken, so they pass)
          if (user.emailVerificationToken !== null) {
            return done(null, false, {
              message:
                "Please verify your email before signing in. Check your inbox, or use \"Forgot password?\" to get a new verification link.",
            });
          }
          return done(null, user);
        } catch (err) {
          return done(err);
        }
      }
    )
  );

  passport.serializeUser((user: any, done) => done(null, user.id));
  passport.deserializeUser(async (id: string, done) => {
    try {
      const user = await storage.getUser(id);
      done(null, user || false);
    } catch (err) {
      done(err);
    }
  });

  // POST /api/auth/login
  app.post("/api/auth/login", (req, res, next) => {
    passport.authenticate("local", (err: any, user: any, info: any) => {
      if (err) return next(err);
      if (!user) {
        return res.status(401).json({ error: info?.message || "Login failed" });
      }
      req.logIn(user, (loginErr) => {
        if (loginErr) return next(loginErr);
        if (user.orgId && !(req.session as any).activeOrgId) {
          (req.session as any).activeOrgId = user.orgId;
        }
        req.session.save((saveErr) => {
          if (saveErr) return next(saveErr);
          return res.json({
            success: true,
            user: {
              id: user.id,
              email: user.email,
              firstName: user.firstName,
              lastName: user.lastName,
            },
          });
        });
      });
    })(req, res, next);
  });

  // POST /api/auth/request-magic-link — self-service 30-minute single-use 1-click sign-in email
  app.post("/api/auth/request-magic-link", async (req, res) => {
    try {
      const rawEmail = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
      if (!rawEmail || !rawEmail.includes("@")) {
        return res.status(400).json({ error: "Please enter a valid email address." });
      }

      const genericResponse = {
        success: true,
        message: "If that email has an account, we sent a 1-click sign-in link to your inbox.",
      };

      const now = Date.now();
      const lastRequested = magicLinkRequestCooldown.get(rawEmail) || 0;
      if (now - lastRequested < 30_000) {
        return res.json(genericResponse);
      }
      magicLinkRequestCooldown.set(rawEmail, now);

      const user = await storage.getUserByEmail(rawEmail);
      if (!user) {
        return res.json(genericResponse);
      }

      // Resolve an active workspace for this user
      const userOrgs = await storage.getUserOrgs(user.id);
      const activeOrgId =
        (user.orgId && userOrgs.some((o) => o.orgId === user.orgId) ? user.orgId : null) ||
        userOrgs[0]?.orgId ||
        user.orgId;
      if (!activeOrgId) {
        return res.json(genericResponse);
      }

      const rawToken = randomBytes(32).toString("hex");
      const tokenHash = createHash("sha256").update(rawToken).digest("hex");
      const expiresAt = new Date(now + 30 * 60 * 1000); // 30 minutes
      await db.insert(magicLoginLinks).values({
        tokenHash,
        userId: user.id,
        orgId: activeOrgId,
        createdBy: user.id,
        expiresAt,
        singleUse: true,
      });

      const magicUrl = `${getBaseUrl(req as any)}/magic-login/${rawToken}`;
      try {
        await sendMagicSignInEmail(rawEmail, magicUrl);
      } catch (emailErr) {
        console.error("[AUTH] Failed to send magic sign-in email:", emailErr);
      }

      return res.json(genericResponse);
    } catch (err) {
      console.error("[AUTH] Request magic link error:", err);
      return res.status(500).json({ error: "Could not send sign-in link. Please try again." });
    }
  });

  // POST /api/auth/logout
  app.post("/api/auth/logout", (req, res) => {
    req.logout(() => {
      res.json({ success: true });
    });
  });

  // Keep legacy GET /api/logout redirect for any bookmarked links
  app.get("/api/logout", (req, res) => {
    req.logout(() => {
      res.redirect("/");
    });
  });

  // Retired: never create a verified account from an unverified email address.
  app.post("/api/auth/register", (_req, res) => {
    return res.status(410).json({
      error: "Please use organisation signup or your invitation link.",
    });
  });

  // POST /api/auth/register-org — self-service sign-up: creates org + admin user + sends verification email
  app.post("/api/auth/register-org", async (req, res) => {
    try {
      const publicSignupEnabled = process.env.PUBLIC_SIGNUP_ENABLED === "true";
      if (!publicSignupEnabled) {
        return res.status(403).json({ error: "Sign-up is currently invitation-only." });
      }

      const { email, password, firstName, lastName, companyName } = req.body;
      if (!email || !password || !companyName) {
        return res.status(400).json({ error: "Email, password, and company name are required." });
      }
      if (password.length < 8) {
        return res.status(400).json({ error: "Password must be at least 8 characters." });
      }

      const normalizedEmail = email.toLowerCase().trim();
      const existing = await storage.getUserByEmail(normalizedEmail);
      if (existing) {
        if (existing.passwordHash) {
          return res.status(409).json({ error: "An account already exists with this email. Please sign in." });
        } else {
          return res.status(409).json({
            error: "This email is already registered. Please use \"Forgot password?\" to set your password.",
          });
        }
      }

      // Create organisation with a unique slug
      const baseSlug = slugify(companyName.trim());
      let slug = baseSlug;
      let suffix = 1;
      while (await storage.getOrganisationBySlug(slug)) {
        slug = `${baseSlug}-${suffix++}`;
      }

      // Atomically create org + admin user + role in one transaction
      const hash = await bcrypt.hash(password, 12);
      const userId = randomUUID();
      const verificationToken = randomUUID();

      const { user } = await storage.registerOrgWithAdmin({
        orgName: companyName.trim(),
        slug,
        userId,
        email: normalizedEmail,
        firstName: firstName?.trim() || null,
        lastName: lastName?.trim() || null,
        passwordHash: hash,
        verificationToken,
      });

      const base = getBaseUrl(req as any);
      try {
        await sendVerificationEmail(normalizedEmail, verificationToken, base);
      } catch (emailErr) {
        console.error("[AUTH] Failed to send verification email:", emailErr);
      }

      return res.status(201).json({
        success: true,
        message: "Workspace created! Please check your email to verify your account.",
      });
    } catch (err) {
      console.error("[AUTH] Register-org error:", err);
      return res.status(500).json({ error: "Registration failed. Please try again." });
    }
  });

  // POST /api/auth/complete-onboarding
  app.post("/api/auth/complete-onboarding", async (req, res) => {
    if (!req.isAuthenticated() || !req.user) {
      return res.status(401).json({ error: "Authentication required" });
    }
    try {
      const userId = (req.user as any).id;
      await storage.completeOnboarding(userId);
      return res.json({ success: true });
    } catch (err) {
      console.error("[AUTH] Complete onboarding error:", err);
      return res.status(500).json({ error: "Failed to complete onboarding." });
    }
  });

  // POST /api/auth/forgot-password
  app.post("/api/auth/forgot-password", async (req, res) => {
    try {
      const { email } = req.body;
      if (!email) {
        return res.status(400).json({ error: "Email is required." });
      }

      const normalizedEmail = email.toLowerCase().trim();
      // Always respond success to prevent email enumeration
      const user = await storage.getUserByEmail(normalizedEmail);
      if (!user) {
        return res.json({
          success: true,
          message: "If that email is registered, a reset link has been sent.",
        });
      }

      const token = randomUUID();
      const expiry = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours
      await storage.setPasswordResetToken(user.id, token, expiry);

      const baseUrl = getBaseUrl(req as any);

      try {
        await sendPasswordResetEmail(normalizedEmail, token, baseUrl);
      } catch (emailErr) {
        console.error("[AUTH] Failed to send reset email:", emailErr);
      }

      return res.json({
        success: true,
        message: "If that email is registered, a reset link has been sent.",
      });
    } catch (err) {
      console.error("[AUTH] Forgot password error:", err);
      return res.status(500).json({ error: "Failed to process request. Please try again." });
    }
  });

  // POST /api/auth/reset-password
  app.post("/api/auth/reset-password", async (req, res) => {
    try {
      const { token, password } = req.body;
      if (!token || !password) {
        return res.status(400).json({ error: "Token and password are required." });
      }
      if (password.length < 8) {
        return res.status(400).json({ error: "Password must be at least 8 characters." });
      }

      const user = await storage.getUserByResetToken(token);
      if (
        !user ||
        !user.passwordResetTokenExpiry ||
        user.passwordResetTokenExpiry < new Date()
      ) {
        return res.status(400).json({
          error: "This reset link is invalid or has expired. Please request a new one.",
        });
      }

      const hash = await bcrypt.hash(password, 12);
      await storage.resetPassword(user.id, hash);

      const freshUser = (await storage.getUser(user.id)) || user;
      return req.logIn(freshUser, (loginErr) => {
        if (loginErr) {
          console.error("[AUTH] Auto-login after password reset failed:", loginErr);
          return res.json({ success: true, signedIn: false, message: "Password reset successfully. You can now sign in." });
        }
        if (freshUser.orgId) {
          (req.session as any).activeOrgId = freshUser.orgId;
        }
        req.session.save(() => {
          return res.json({ success: true, signedIn: true, message: "Password updated! Signing you in..." });
        });
      });
    } catch (err) {
      console.error("[AUTH] Reset password error:", err);
      return res.status(500).json({ error: "Failed to reset password. Please try again." });
    }
  });

  // GET /api/auth/verify-email/:token
  app.get("/api/auth/verify-email/:token", async (req, res) => {
    try {
      const { token } = req.params;
      const user = await storage.verifyEmail(token);
      if (!user) {
        return res.redirect("/login?error=invalid-verification-token");
      }
      return res.redirect("/login?verified=true");
    } catch (err) {
      console.error("[AUTH] Email verification error:", err);
      return res.redirect("/?error=verification-failed");
    }
  });
}

export const isAuthenticated: RequestHandler = (req, res, next) => {
  if (!req.isAuthenticated() || !req.user) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  return next();
};

// Require authentication (any logged-in user)
export const requireAuth: RequestHandler = (req, res, next) => {
  if (!req.isAuthenticated() || !req.user) {
    return res.status(401).json({ error: "Authentication required" });
  }
  // Stamp req.orgId from the session so every route has a single, correct
  // source of truth that reflects the active workspace. NEVER use
  // storage.getUser(userId).orgId for org scoping — it returns the user's
  // home org from the DB and ignores workspace switching.
  (req as any).orgId = (req.user as any).orgId ?? null;
  next();
};

export const MEMBER_PREVIEW_ROLES = ["designer", "project_manager", "external_agency"] as const;

export function isEligibleMemberPreviewRole(role?: string | null): boolean {
  return MEMBER_PREVIEW_ROLES.includes(
    role?.toLowerCase() as (typeof MEMBER_PREVIEW_ROLES)[number]
  );
}

export function shouldBlockMemberPreviewMutation(
  previewUserId: string | undefined,
  method: string,
  path: string
): boolean {
  if (!previewUserId) return false;
  if (path === "/api/member-preview/exit" && method.toUpperCase() === "POST") return false;
  return !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());
}

function clearMemberPreviewSession(req: any) {
  delete req.session.memberPreviewUserId;
  delete req.session.memberPreviewOrgId;
  delete req.session.memberPreviewOriginalUserId;
}

/**
 * Member previews are server-enforced read-only sessions. The exit endpoint is
 * the only mutation allowed while a preview is active.
 */
export const enforceMemberPreviewReadOnly: RequestHandler = (req, res, next) => {
  if (
    shouldBlockMemberPreviewMutation(
      req.session?.memberPreviewUserId,
      req.method,
      req.path
    )
  ) {
    return res.status(403).json({
      error: "This team member preview is read-only. Exit the preview to make changes.",
    });
  }
  next();
};

/**
 * Replace req.user with the selected accepted workspace member for all
 * downstream reads. The active workspace is pinned to the org that the admin
 * started the preview from, so role, project assignments, and feature rows are
 * all resolved in the same workspace.
 */
export const applyMemberPreviewContext: RequestHandler = async (req, _res, next) => {
  const previewUserId = req.session?.memberPreviewUserId;
  const previewOrgId = req.session?.memberPreviewOrgId;
  const originalUserId = req.session?.memberPreviewOriginalUserId;
  if (!previewUserId || !previewOrgId || !originalUserId || !req.user) {
    return next();
  }

  if (req.session?.impersonatingUserId || (req.user as any).id !== originalUserId) {
    clearMemberPreviewSession(req);
    return next();
  }

  try {
    const [previewUser, previewRole, originalRole] = await Promise.all([
      storage.getUser(previewUserId),
      storage.getUserRoleForOrg(previewUserId, previewOrgId),
      storage.getUserRoleForOrg(originalUserId, previewOrgId),
    ]);

    if (
      !previewUser ||
      !isEligibleMemberPreviewRole(previewRole?.role) ||
      originalRole?.role?.toLowerCase() !== "admin"
    ) {
      clearMemberPreviewSession(req);
      return next();
    }

    (req as any).memberPreviewOriginalUser = req.user;
    req.user = {
      ...previewUser,
      orgId: previewOrgId,
    } as Express.User;
    next();
  } catch (error) {
    console.error("[member-preview] Failed to apply preview context:", error);
    clearMemberPreviewSession(req);
    next();
  }
};

async function getActiveWorkspaceRole(req: any) {
  const userId = req.user.id as string;
  const orgId = req.user.orgId ?? null;
  req.orgId = orgId;
  return orgId
    ? storage.getUserRoleForOrg(userId, orgId)
    : storage.getUserRole(userId);
}

// Require admin or designer role
export const requireAdmin: RequestHandler = async (req, res, next) => {
  if (!req.isAuthenticated() || !req.user) {
    return res.status(401).json({ error: "Authentication required" });
  }
  try {
    const userRole = await getActiveWorkspaceRole(req);
    const role = userRole?.role?.toLowerCase();
    if (!userRole || (role !== "designer" && role !== "admin" && !externalAgencyDocumentRequest(req, role))) {
      return res.status(403).json({ error: "Admin or designer access required" });
    }
    next();
  } catch {
    return res.status(500).json({ error: "Failed to check authorization" });
  }
};

// Require admin-only role
export const requireAdminOnly: RequestHandler = async (req, res, next) => {
  if (!req.isAuthenticated() || !req.user) {
    return res.status(401).json({ error: "Authentication required" });
  }
  try {
    const userRole = await getActiveWorkspaceRole(req);
    const role = userRole?.role?.toLowerCase();
    if (!userRole || role !== "admin") {
      return res.status(403).json({ error: "Admin access required" });
    }
    next();
  } catch {
    return res.status(500).json({ error: "Failed to check authorization" });
  }
};

// Require admin, designer, or project_manager role
export const requireProjectManagerOrAdmin: RequestHandler = async (req, res, next) => {
  if (!req.isAuthenticated() || !req.user) {
    return res.status(401).json({ error: "Authentication required" });
  }
  try {
    const userRole = await getActiveWorkspaceRole(req);
    const role = userRole?.role?.toLowerCase();
    if (!userRole || (role !== "designer" && role !== "admin" && role !== "project_manager" && !externalAgencyDocumentRequest(req, role))) {
      return res.status(403).json({ error: "Admin, designer, or project manager access required" });
    }
    next();
  } catch {
    return res.status(500).json({ error: "Failed to check authorization" });
  }
};

// Runtime helper: returns true if the user holds the super-admin privilege,
// either via the DB flag or via the SUPER_ADMIN_EMAILS env var (runtime fallback
// so new deployments work without a migration run).
// If the email list grants access but the DB flag is not yet set, the flag is
// lazily promoted so future checks hit the fast DB path.
export function isSuperAdminUser(user: { id: string; isSuperAdmin?: boolean | null; email?: string | null }): boolean {
  if (user.isSuperAdmin) return true;
  const envEmails = (process.env.SUPER_ADMIN_EMAILS || "")
    .split(",")
    .map(e => e.trim().toLowerCase())
    .filter(Boolean);
  return envEmails.length > 0 && !!user.email && envEmails.includes(user.email.toLowerCase());
}

// Require system-level super-admin flag on the user record.
// Used to gate all /api/superadmin/* routes.
// When a super-admin is impersonating another user, req.user has been swapped to
// the impersonated user by the effective-user middleware in routes.ts.
// In that case session.originalUserId holds the real super-admin's id and is
// used for the privilege check instead of req.user.
export const requireSuperAdmin: RequestHandler = async (req, res, next) => {
  if (!req.isAuthenticated() || !req.user) {
    return res.status(401).json({ error: "Authentication required" });
  }
  try {
    // Use the real super-admin's id when impersonating; fall back to session user.
    const realUserId = req.session?.originalUserId ?? (req.user as { id: string }).id;
    const user = await storage.getUser(realUserId);
    if (!user || !isSuperAdminUser(user)) {
      return res.status(403).json({ error: "Super-admin access required" });
    }
    // Lazy-promote: if email list grants access but DB flag is not yet set, fix it.
    if (!user.isSuperAdmin) {
      storage.setUserSuperAdmin(user.id, true).catch(() => {});
    }
    next();
  } catch {
    return res.status(500).json({ error: "Failed to check authorization" });
  }
};
