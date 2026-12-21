import { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function formatErrorResponse(code: string, message: string) {
  return {
    error: {
      code,
      message,
    },
  };
}

export function globalErrorHandler(
  error: FastifyError | AppError | ZodError | Error,
  _request: FastifyRequest,
  reply: FastifyReply
) {
  if (error instanceof AppError) {
    return reply.status(error.statusCode).send(formatErrorResponse(error.code, error.message));
  }

  if (error instanceof ZodError) {
    const firstIssue = error.issues[0];
    const message = firstIssue
      ? `${firstIssue.path.length ? `${firstIssue.path.join('.')}: ` : ''}${firstIssue.message}`
      : 'Data yang dikirim tidak valid. Periksa kembali isian Anda.';
    return reply.status(400).send(formatErrorResponse('VALIDATION_ERROR', message));
  }

  if ('statusCode' in error && typeof error.statusCode === 'number') {
    if (error.statusCode === 429) {
      return reply
        .status(429)
        .send(
          formatErrorResponse(
            'RATE_LIMITED',
            'Terlalu banyak permintaan. Tunggu beberapa saat lalu coba lagi.'
          )
        );
    }
    if (error.statusCode >= 400 && error.statusCode < 500) {
      return reply
        .status(error.statusCode)
        .send(formatErrorResponse('BAD_REQUEST', error.message || 'Permintaan tidak valid.'));
    }
  }

  _request.log.error(error);
  return reply
    .status(500)
    .send(
      formatErrorResponse(
        'INTERNAL_SERVER_ERROR',
        'Terjadi kendala pada server. Silakan coba kembali beberapa saat lagi.'
      )
    );
}
