/**
 * Builds an Express app wired with auth + routes for integration testing.
 * Does NOT run database migrations — the dev DB is assumed to be up to date.
 * registerRoutes() calls setupAuth() internally, so we only need json middleware here.
 */
import express from "express";
import { registerRoutes } from "../../server/routes";
import type { Server } from "http";

export async function createTestApp(): Promise<{ app: express.Express; server: Server }> {
  const app = express();

  app.use(express.json({ limit: "10mb" }));
  app.use(express.urlencoded({ extended: false, limit: "10mb" }));

  // registerRoutes also calls setupAuth (session, passport, login/logout endpoints)
  const server = await registerRoutes(app);

  return { app, server };
}
