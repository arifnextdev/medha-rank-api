import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CacheService } from '../../common/services/cache.service';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { QUEUES } from '../../queues/queue.constants';

@Injectable()
export class AdminSystemService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    @InjectQueue(QUEUES.EMAIL) private emailQueue: Queue,
    @InjectQueue(QUEUES.NOTIFICATION) private notificationQueue: Queue,
    @InjectQueue(QUEUES.ANALYTICS) private analyticsQueue: Queue,
  ) {}

  private getQueue(name: string): Queue {
    const map: Record<string, Queue> = {
      [QUEUES.EMAIL]: this.emailQueue,
      [QUEUES.NOTIFICATION]: this.notificationQueue,
      [QUEUES.ANALYTICS]: this.analyticsQueue,
    };
    const q = map[name];
    if (!q) throw new NotFoundException(`Queue '${name}' not found`);
    return q;
  }

  async getSystemHealth() {
    try {
      const dbStart = Date.now();
      await this.prisma.$queryRaw`SELECT 1`;
      const dbResponseTime = Date.now() - dbStart;

      let redisStatus = 'disconnected';
      let redisResponseTime = 0;
      try {
        const redisStart = Date.now();
        await this.cache.ping();
        redisResponseTime = Date.now() - redisStart;
        redisStatus = 'connected';
      } catch {
        redisStatus = 'disconnected';
      }

      const uptime = Math.floor(process.uptime());
      const memoryUsage = process.memoryUsage();
      const totalMemory = memoryUsage.heapTotal;
      const usedMemory = memoryUsage.heapUsed;
      const memoryPercentage = Math.round((usedMemory / totalMemory) * 100);

      let status: 'healthy' | 'warning' | 'critical' = 'healthy';
      if (memoryPercentage > 90 || dbResponseTime > 1000) {
        status = 'critical';
      } else if (memoryPercentage > 75 || dbResponseTime > 500) {
        status = 'warning';
      }

      return {
        status,
        uptime,
        memory: { used: usedMemory, total: totalMemory, percentage: memoryPercentage },
        database: { status: 'connected', responseTime: dbResponseTime },
        redis: { status: redisStatus, responseTime: redisResponseTime },
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      return {
        status: 'critical',
        uptime: Math.floor(process.uptime()),
        memory: { used: 0, total: 0, percentage: 0 },
        database: { status: 'disconnected', responseTime: 0 },
        redis: { status: 'disconnected', responseTime: 0 },
        error: (error as Error).message,
        timestamp: new Date().toISOString(),
      };
    }
  }

  async getSystemLogs() {
    return [
      { timestamp: new Date(Date.now() - 1000 * 60 * 5).toISOString(), level: 'INFO', message: 'Application started successfully' },
      { timestamp: new Date(Date.now() - 1000 * 60 * 3).toISOString(), level: 'INFO', message: 'Database connection established' },
      { timestamp: new Date(Date.now() - 1000 * 60).toISOString(), level: 'WARN', message: 'High memory usage detected' },
    ];
  }

  async getAuditLogs() {
    try {
      const auditLogs = await this.prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: { user: { select: { name: true } } },
      });
      return auditLogs.map((log) => ({
        id: log.id,
        action: log.action,
        resource: log.entity,
        resourceId: log.entityId,
        userId: log.userId,
        userName: log.user?.name || 'Unknown User',
        ipAddress: log.ip || 'N/A',
        userAgent: log.userAgent || 'N/A',
        timestamp: log.createdAt.toISOString(),
        details: log.changes,
      }));
    } catch {
      return [];
    }
  }

  async clearCache() {
    try {
      await this.cache.clear();
      return { status: true, message: 'Cache cleared successfully', timestamp: new Date().toISOString() };
    } catch (error) {
      return { status: false, message: 'Failed to clear cache', error: (error as Error).message, timestamp: new Date().toISOString() };
    }
  }

  async getDatabaseStats() {
    try {
      const [userCount, blogCount, roleCount, permissionCount] = await Promise.all([
        this.prisma.user.count(),
        this.prisma.blog.count().catch(() => 0),
        this.prisma.role.count(),
        this.prisma.permission.count(),
      ]);

      let databaseSize = 'Unknown';
      try {
        const dbSize = await this.prisma.$queryRaw<Array<{ size: string }>>`
          SELECT pg_size_pretty(pg_database_size(current_database())) as size
        `;
        databaseSize = dbSize[0]?.size || 'Unknown';
      } catch {
        // Ignore if not PostgreSQL
      }

      return { totalUsers: userCount, totalBlogs: blogCount, totalRoles: roleCount, totalPermissions: permissionCount, databaseSize, timestamp: new Date().toISOString() };
    } catch (error) {
      return { totalUsers: 0, totalBlogs: 0, totalRoles: 0, totalPermissions: 0, databaseSize: 'Unknown', error: (error as Error).message, timestamp: new Date().toISOString() };
    }
  }

  // ==================== Queue Management ====================

  async getQueues() {
    const queues = [
      { name: QUEUES.EMAIL, queue: this.emailQueue },
      { name: QUEUES.NOTIFICATION, queue: this.notificationQueue },
      { name: QUEUES.ANALYTICS, queue: this.analyticsQueue },
    ];
    return Promise.all(
      queues.map(async ({ name, queue }) => {
        const [waiting, active, failed, delayed, completed] = await Promise.all([
          queue.getWaitingCount(),
          queue.getActiveCount(),
          queue.getFailedCount(),
          queue.getDelayedCount(),
          queue.getCompletedCount(),
        ]);
        return { name, waiting, active, failed, delayed, completed };
      }),
    );
  }

  async getQueueJobs(name: string, status = 'failed', page = 1) {
    const queue = this.getQueue(name);
    const pageSize = 20;
    const start = (page - 1) * pageSize;
    const end = start + pageSize - 1;
    type JobState = 'completed' | 'failed' | 'delayed' | 'active' | 'waiting' | 'waiting-children' | 'prioritized' | 'paused' | 'repeat';
    const validStatuses: JobState[] = ['completed', 'failed', 'delayed', 'active', 'waiting'];
    const jobStatus: JobState = validStatuses.includes(status as JobState) ? (status as JobState) : 'failed';
    const jobs = await queue.getJobs([jobStatus], start, end);
    return { name, status: jobStatus, page, jobs: jobs.map((j) => ({ id: j.id, name: j.name, data: j.data, attemptsMade: j.attemptsMade, failedReason: (j as any).failedReason, timestamp: j.timestamp })) };
  }

  async retryJob(queueName: string, jobId: string) {
    const queue = this.getQueue(queueName);
    const job = await queue.getJob(jobId);
    if (!job) throw new NotFoundException(`Job '${jobId}' not found in queue '${queueName}'`);
    await job.retry();
    return { message: `Job ${jobId} retried` };
  }

  async removeJob(queueName: string, jobId: string) {
    const queue = this.getQueue(queueName);
    const job = await queue.getJob(jobId);
    if (!job) throw new NotFoundException(`Job '${jobId}' not found in queue '${queueName}'`);
    await job.remove();
    return { message: `Job ${jobId} removed` };
  }

  async cleanQueue(queueName: string, status = 'failed', olderThanMs = 86400_000) {
    const queue = this.getQueue(queueName);
    type CleanStatus = 'completed' | 'wait' | 'active' | 'paused' | 'prioritized' | 'delayed' | 'failed';
    const validStatuses: CleanStatus[] = ['completed', 'wait', 'active', 'paused', 'prioritized', 'delayed', 'failed'];
    const cleanStatus: CleanStatus = validStatuses.includes(status as CleanStatus) ? (status as CleanStatus) : 'failed';
    const removed = await queue.clean(olderThanMs, 1000, cleanStatus);
    return { message: `Cleaned ${removed.length} jobs from ${queueName}`, removed: removed.length };
  }

  // ==================== Feature Flags ====================

  async getFeatureFlags() {
    const db = this.prisma as any;
    return db.featureFlag.findMany({ orderBy: { key: 'asc' } });
  }

  async createFeatureFlag(dto: { key: string; description?: string; isEnabled?: boolean; rollout?: number; audience?: object; createdBy?: string }) {
    const db = this.prisma as any;
    return db.featureFlag.create({ data: { ...dto, audience: dto.audience as any } });
  }

  async updateFeatureFlag(key: string, dto: Partial<{ description: string; isEnabled: boolean; rollout: number; audience: object; updatedBy: string }>) {
    const db = this.prisma as any;
    return db.featureFlag.update({ where: { key }, data: { ...dto, audience: dto.audience as any } });
  }

  async deleteFeatureFlag(key: string) {
    const db = this.prisma as any;
    await db.featureFlag.delete({ where: { key } });
    return { message: `Feature flag '${key}' deleted` };
  }

  // ==================== Maintenance Mode ====================

  async setMaintenance(enabled: boolean, message?: string, allowedRoles?: string[]) {
    const data = { enabled, message: message ?? '', allowedRoles: allowedRoles ?? [], updatedAt: new Date().toISOString() };
    await this.cache.set('system:maintenance', data, 86400);
    return data;
  }

  async getMaintenance() {
    const data = await this.cache.get<{ enabled: boolean; message: string; allowedRoles: string[]; updatedAt: string }>('system:maintenance');
    return data ?? { enabled: false, message: '', allowedRoles: [], updatedAt: null };
  }

  // ==================== Cache Flush ====================

  async flushCache(key?: string) {
    if (key) {
      await this.cache.del(key);
      return { message: `Cache key '${key}' deleted` };
    }
    await this.cache.clear();
    return { message: 'All cache cleared' };
  }
}
