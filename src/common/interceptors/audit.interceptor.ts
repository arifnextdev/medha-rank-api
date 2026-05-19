import { Injectable, NestInterceptor, ExecutionContext, CallHandler } from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { AuditService } from '../services/audit.service';
import { Request } from 'express';

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private readonly auditService: AuditService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<Request & { user?: { userId?: string; id?: string }; correlationId?: string }>();

    if (req.method === 'GET') return next.handle();

    const urlParts = req.path.replace('/api/v1/admin/', '').split('/');
    const entity = urlParts[0] ?? 'unknown';
    const entityId = urlParts[1] ?? req.correlationId ?? 'unknown';
    const action = `admin.${req.method.toLowerCase()}.${entity}`;
    const userId = req.user?.userId ?? req.user?.id;

    return next.handle().pipe(
      tap({
        next: () => {
          void this.auditService.log({
            userId,
            action,
            entity,
            entityId,
            ip: req.ip,
            userAgent: req.get('user-agent'),
          });
        },
      }),
    );
  }
}
