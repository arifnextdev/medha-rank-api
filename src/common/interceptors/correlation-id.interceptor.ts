import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';

@Injectable()
export class CorrelationIdInterceptor implements NestInterceptor {
  private readonly logger = new Logger(CorrelationIdInterceptor.name);

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest();
    const response = context.switchToHttp().getResponse();

    const correlationId: string =
      (request.headers['x-request-id'] as string) ||
      (request.headers['x-correlation-id'] as string) ||
      crypto.randomUUID();

    request.correlationId = correlationId;
    response.setHeader('X-Request-ID', correlationId);

    const startTime = Date.now();

    return next.handle().pipe(
      tap({
        next: () => {
          this.logger.log(
            `[${correlationId}] completed in ${Date.now() - startTime}ms`,
          );
        },
        error: (err: Error) => {
          this.logger.error(
            `[${correlationId}] failed in ${Date.now() - startTime}ms: ${err.message}`,
          );
        },
      }),
    );
  }
}
