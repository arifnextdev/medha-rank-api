export const PERMISSIONS = {
  Blog: {
    read: 'blog.read',
    create: 'blog.create',
    update: 'blog.update',
    delete: 'blog.delete',
    publish: 'blog.publish',
  },
  User: {
    read: 'user.read',
    update: 'user.update',
    delete: 'user.delete',
    impersonate: 'user.impersonate',
    suspend: 'user.suspend',
  },
  Role: {
    read: 'role.read',
    manage: 'role.manage',
  },
  Media: {
    read: 'media.read',
    upload: 'media.upload',
    delete: 'media.delete',
  },
  Cms: {
    read: 'cms.read',
    update: 'cms.update',
  },
  Comment: {
    read: 'comment.read',
    moderate: 'comment.moderate',
    delete: 'comment.delete',
  },
  Billing: {
    read: 'billing.read',
    manage: 'billing.manage',
    refund: 'billing.refund',
  },
  Analytics: {
    read: 'analytics.read',
  },
  System: {
    read: 'system.read',
    manage: 'system.manage',
  },
  AuditLog: {
    read: 'audit_log.read',
  },
} as const;

type PermGroup = typeof PERMISSIONS;
export type Permission = {
  [K in keyof PermGroup]: PermGroup[K][keyof PermGroup[K]];
}[keyof PermGroup];

export const ALL_PERMISSIONS: Permission[] = Object.values(PERMISSIONS).flatMap(
  (group) => Object.values(group),
) as Permission[];
