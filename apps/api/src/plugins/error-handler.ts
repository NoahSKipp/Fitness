import fp from "fastify-plugin";
import { MailError } from "../services/mail.js";
import { hasZodFastifySchemaValidationErrors, isResponseSerializationError } from "fastify-type-provider-zod";

export const errorHandlerPlugin = fp(async (app) => {
  app.setErrorHandler((error: Error & { statusCode?: number; code?: string; cause?: { code?: string } }, request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) {
      return reply.code(400).send({
        error: "validation_error",
        message: "Request validation failed.",
        details: error.validation,
      });
    }

    if (isResponseSerializationError(error)) {
      request.log.error({ err: error }, "Response serialization error");
      return reply.code(500).send({
        error: "serialization_error",
        message: "Internal response serialization error.",
      });
    }

    const pgCode = error.code ?? error.cause?.code;
    if (pgCode === "23505") {
      return reply.code(409).send({
        error: "conflict",
        message: "A record with this unique value already exists.",
      });
    }
    if (pgCode === "22P02") {
      return reply.code(400).send({
        error: "invalid_identifier",
        message: "Invalid ID or value format.",
      });
    }
    if (pgCode === "23503") {
      return reply.code(400).send({
        error: "reference_error",
        message: "Referenced resource does not exist or is still in use.",
      });
    }

    if (error instanceof MailError) {
      return reply.code(error.statusCode).send({ error: "mail_failed", message: error.message });
    }

    const statusCode = error.statusCode && error.statusCode >= 400 && error.statusCode < 600
      ? error.statusCode
      : 500;

    if (statusCode >= 500) {
      request.log.error({ err: error }, "Unhandled server error");
    }

    return reply.code(statusCode).send({
      error: statusCode >= 500 ? "internal_error" : "request_error",
      message: statusCode >= 500 ? "An unexpected server error occurred." : error.message,
    });
  });
});
