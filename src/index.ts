import { Hono } from "hono";
import { createApiRouter } from "./api";
import { getSettings, purgeExpiredEmails, purgeStaleLoginAttempts } from "./db";
import { handleInboundEmail } from "./mail";
import { type AppEnv, logEvent } from "./types";
import { APP_CSS, APP_JS, renderIndexHtml } from "./ui";

const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "frame-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export function createApp(): Hono<{ Bindings: AppEnv }> {
  const app = new Hono<{ Bindings: AppEnv }>();

  // Global security headers
  app.use("*", async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "no-referrer");
    c.header("Content-Security-Policy", CSP_HEADER);
  });

  app.get("/", (c) => {
    const html = renderIndexHtml(
      c.env.APP_TITLE || "Domain Inbox",
      c.env.MAIL_DOMAIN || "example.com",
    );
    return c.html(html, 200, { "Cache-Control": "no-store" });
  });

  app.get("/assets/app.css", (c) => {
    return c.body(APP_CSS, 200, {
      "Content-Type": "text/css; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    });
  });

  app.get("/assets/app.js", (c) => {
    return c.body(APP_JS, 200, {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    });
  });

  app.route("/api", createApiRouter());

  app.notFound((c) => c.json({ error: "Not Found" }, 404));

  app.onError((err, c) => {
    logEvent("error", "http_unhandled_error", {
      path: c.req.path,
      error: err instanceof Error ? err.message : String(err),
    });
    return c.json({ error: "Internal Server Error" }, 500);
  });

  return app;
}

const app = createApp();

export default {
  async fetch(request: Request, env: AppEnv, ctx: ExecutionContext): Promise<Response> {
    return app.fetch(request, env, ctx);
  },

  async email(
    message: ForwardableEmailMessage,
    env: AppEnv,
    ctx: ExecutionContext,
  ): Promise<void> {
    await handleInboundEmail(message, env, ctx);
  },

  async scheduled(
    controller: ScheduledController,
    env: AppEnv,
    ctx: ExecutionContext,
  ): Promise<void> {
    ctx.waitUntil(
      (async () => {
        const settings = await getSettings(env.DB, env);
        const [deletedEmails, deletedLockouts] = await Promise.all([
          purgeExpiredEmails(env.DB, settings.retention_days),
          purgeStaleLoginAttempts(env.DB),
        ]);
        logEvent("info", "cron_retention_purge", {
          cron: controller.cron,
          retentionDays: settings.retention_days,
          deletedEmails,
          deletedLockouts,
        });
      })(),
    );
  },
} satisfies ExportedHandler<AppEnv>;
