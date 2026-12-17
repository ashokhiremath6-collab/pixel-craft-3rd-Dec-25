import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Badge } from "@/components/ui/badge";
import { BookOpen, EyeOff, HelpCircle, Lightbulb } from "lucide-react";
import { FEATURE_HINTS, type FeatureHintKey } from "@/lib/featureHelpContent";
import { useFeatureHints, useIsTouchDevice } from "@/hooks/useFeatureHints";

export interface FeatureHintProps {
  /** Key into FEATURE_HINTS registry */
  id: FeatureHintKey;
  children: ReactNode;
  /** Preferred side for the floating hint card */
  side?: "top" | "right" | "bottom" | "left";
  /** Alignment relative to trigger */
  align?: "start" | "center" | "end";
  /** Hover linger delay in ms before opening (default 700ms) */
  lingerMs?: number;
  /** Hide the "Read full guide" link (e.g. inside Client Portal where /user-guide is not used) */
  hideGuideLink?: boolean;
  /** Optional className for the wrapper element */
  className?: string;
  /** Override user ID (mainly for tests) */
  userIdOverride?: string | null;
  /** Force touch trigger button visible (useful for mobile or tests) */
  forceTouchTrigger?: boolean;
  /** Called when navigating to the full guide (e.g. to close a mobile sidebar) */
  onGuideNavigate?: () => void;
}

export function FeatureHint({
  id,
  children,
  side = "right",
  align = "start",
  lingerMs = 700,
  hideGuideLink = false,
  className,
  userIdOverride,
  forceTouchTrigger = false,
  onGuideNavigate,
}: FeatureHintProps) {
  const entry = FEATURE_HINTS[id];
  const { enabled, setEnabled } = useFeatureHints(userIdOverride);
  const isTouch = useIsTouchDevice() || forceTouchTrigger;
  const [, navigate] = useLocation();

  const [open, setOpen] = useState(false);
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimers = useCallback(() => {
    if (openTimerRef.current) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      clearTimers();
      setOpen(false);
    }
  }, [enabled, clearTimers]);

  useEffect(() => () => clearTimers(), [clearTimers]);

  if (!entry || !enabled) {
    return <>{children}</>;
  }

  const scheduleOpen = () => {
    if (isTouch) return;
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (open || openTimerRef.current) return;
    openTimerRef.current = setTimeout(() => {
      openTimerRef.current = null;
      setOpen(true);
    }, lingerMs);
  };

  const scheduleClose = () => {
    if (isTouch) return;
    if (openTimerRef.current) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setOpen(false);
    }, 180);
  };

  const keepOpen = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const dismissImmediately = () => {
    clearTimers();
    setOpen(false);
  };

  const handleGuideClick = () => {
    dismissImmediately();
    onGuideNavigate?.();
    const section = entry.guideSectionId ? `?section=${encodeURIComponent(entry.guideSectionId)}` : "";
    navigate(`/user-guide${section}`);
  };

  const handleHideHints = () => {
    dismissImmediately();
    setEnabled(false);
  };

  return (
    <Popover open={open} onOpenChange={(next) => { if (!next) clearTimers(); setOpen(next); }}>
      <PopoverAnchor asChild>
        <div
          className={className ? `relative ${className}` : "relative inline-flex items-center max-w-full"}
          onMouseEnter={scheduleOpen}
          onMouseLeave={scheduleClose}
          onClickCapture={dismissImmediately}
        >
          {children}
          {isTouch && (
            <button
              type="button"
              aria-label={`Explain ${entry.title}`}
              data-testid={`feature-hint-touch-${id}`}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setOpen((prev) => !prev);
              }}
              className="ml-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-muted-foreground/80 hover:bg-muted hover:text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </PopoverAnchor>

      <PopoverContent
        side={side}
        align={align}
        sideOffset={10}
        collisionPadding={12}
        onMouseEnter={keepOpen}
        onMouseLeave={scheduleClose}
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        data-testid={`feature-hint-card-${id}`}
        className="w-80 p-0 shadow-lg border-border/90 overflow-hidden z-50"
      >
        <div className="p-3.5 space-y-3">
          {/* Header */}
          <div className="flex items-start justify-between gap-2">
            <h4 className="text-sm font-semibold leading-snug text-foreground">
              {entry.title}
            </h4>
            <Badge variant="secondary" className="shrink-0 text-[10px] font-medium px-1.5 py-0 h-5">
              {entry.category}
            </Badge>
          </div>

          {/* What it is */}
          <p className="text-xs leading-relaxed text-muted-foreground">
            {entry.whatItIs}
          </p>

          {/* How to use it */}
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-foreground/80">
              How to use it
            </p>
            <ol className="space-y-1.5">
              {entry.howToUse.map((step, index) => (
                <li key={index} className="flex items-start gap-2 text-xs leading-snug text-muted-foreground">
                  <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[10px] font-semibold text-primary">
                    {index + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>

          {/* Practical tip */}
          <div className="flex items-start gap-2 rounded-md border border-amber-200/80 bg-amber-50/70 p-2 text-[11px] leading-snug text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100">
            <Lightbulb className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <span>{entry.tip}</span>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t bg-muted/30 px-3.5 py-2 text-[11px]">
          {!hideGuideLink && entry.guideSectionId ? (
            <button
              type="button"
              onClick={handleGuideClick}
              data-testid={`feature-hint-guide-${id}`}
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
            >
              <BookOpen className="h-3 w-3" />
              Read full guide →
            </button>
          ) : (
            <span className="text-muted-foreground">Linger on any item for help</span>
          )}
          <button
            type="button"
            onClick={handleHideHints}
            data-testid={`feature-hint-hide-${id}`}
            className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
          >
            <EyeOff className="h-3 w-3" />
            Hide hints
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
