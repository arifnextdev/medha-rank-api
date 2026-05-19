export enum PlatformRole {
  SUPER_ADMIN = 'SUPER_ADMIN',
  ADMIN = 'ADMIN',
  MODERATOR = 'MODERATOR',
  SUPPORT = 'SUPPORT',
  EDITOR = 'EDITOR',
  USER = 'USER',
}

export const ADMIN_ROLES: PlatformRole[] = [
  PlatformRole.SUPER_ADMIN,
  PlatformRole.ADMIN,
  PlatformRole.MODERATOR,
  PlatformRole.SUPPORT,
  PlatformRole.EDITOR,
];

export const STAFF_ROLES = ADMIN_ROLES;
