import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../db/client.js";
import { users } from "../db/schema.js";
import { getMailAdminView, sendMail, updateMailSettings } from "../services/mail.js";
import { limit } from "../services/rate-limit.js";
import { requireAdmin } from "./admin-foods.js";

const WHAT = "email";

export const adminMailRoutes: FastifyPluginAsync = async (fastify) => {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const schema = (summary: string) => ({ tags: ["Admin"], summary, security: [{ bearerAuth: [] }] });
  const session = app.authenticate([], { jwtOnly: true });

  app.get(
    "/",
    { preHandler: [session], schema: schema("Admin-only: how this server sends emails (password never returned)") },
    async (request, reply) => {
      if (!(await requireAdmin(request, reply, WHAT))) return;
      return getMailAdminView();
    }
  );

  app.put(
    "/",
    {
      preHandler: [session],
      schema: {
        ...schema("Admin-only: set the email service and whether new accounts confirm their address"),
        body: z.object({
          host: z.string().trim().regex(/^[a-zA-Z0-9.-]+$/, "Enter only the server name, for example smtp.example.com").max(255).optional(),
          port: z.number().int().min(1).max(65535).optional(),
          user: z.string().trim().max(300).optional(),
          password: z.string().max(500).optional(),
          from: z.email().max(255).optional(),
          confirm_sign_ups: z.boolean().optional(),
          clear: z.boolean().optional(),
        }),
      },
    },
    async (request, reply) => {
      if (!(await requireAdmin(request, reply, WHAT))) return;
      if (request.body.host && !request.body.from) {
        return reply.code(400).send({ error: "from_missing", message: "Enter the address emails are sent from." });
      }
      await updateMailSettings(request.body);
      return reply.send(await getMailAdminView());
    }
  );

  app.post(
    "/test",
    { preHandler: [session, limit("mail-test", 10, 10)], schema: schema("Admin-only: send a test email to yourself") },
    async (request, reply) => {
      if (!(await requireAdmin(request, reply, WHAT))) return;
      const [me] = await getDb().select({ email: users.email }).from(users).where(eq(users.id, request.auth.userId)).limit(1);
      try {
        await sendMail({ to: me.email, subject: "Anvil test email", text: "It works. Your Anvil server can send emails." });
      } catch (err) {
        const why = err instanceof Error ? err.message : "unknown error";
        return reply.code(502).send({ error: "mail_failed", message: `The email could not be sent: ${why}` });
      }
      return reply.send({ sent_to: me.email });
    }
  );
};
