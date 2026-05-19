export const QUEUES = {
  NOTIFICATION: 'notification',
  EMAIL: 'email',
  ANALYTICS: 'analytics',
  PUSH: 'push',
  BILLING: 'billing',
  WEBHOOK: 'webhook',
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];
