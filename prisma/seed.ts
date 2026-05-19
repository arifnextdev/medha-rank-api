import { config } from 'dotenv';
import { PrismaClient } from '../src/generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcrypt';
import { ALL_PERMISSIONS, PERMISSIONS } from '../src/common/auth/permissions';
import { PlatformRole } from '../src/common/auth/roles';

config();

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL as string,
});
const prisma = new PrismaClient({ adapter });

async function main() {
  console.log('Starting database seeding...');

  // Create all 6 platform roles
  const roleDefinitions: { name: PlatformRole; description: string }[] = [
    { name: PlatformRole.SUPER_ADMIN, description: 'Super Administrator with system-level access' },
    { name: PlatformRole.ADMIN,       description: 'Administrator with full access to content management' },
    { name: PlatformRole.MODERATOR,   description: 'Moderator with content moderation access' },
    { name: PlatformRole.SUPPORT,     description: 'Support staff with read and limited write access' },
    { name: PlatformRole.EDITOR,      description: 'Editor with blog and content management access' },
    { name: PlatformRole.USER,        description: 'Standard user with limited access' },
  ];

  const roles = await Promise.all(
    roleDefinitions.map((r) =>
      prisma.role.upsert({
        where: { name: r.name },
        update: {},
        create: r,
      }),
    ),
  );

  console.log('Roles created:', roles.map((r) => r.name).join(', '));

  // Create all permissions from PERMISSIONS const
  const permissions = await Promise.all(
    ALL_PERMISSIONS.map((name) =>
      prisma.permission.upsert({
        where: { name },
        update: {},
        create: { name, description: `Permission: ${name}` },
      }),
    ),
  );

  console.log('Permissions created:', permissions.map((p) => p.name).join(', '));

  const permByName = new Map(permissions.map((p) => [p.name, p]));

  // Helper to assign a set of permission names to a role
  async function assignPermissions(roleId: string, permNames: string[]) {
    for (const name of permNames) {
      const perm = permByName.get(name);
      if (!perm) continue;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId, permissionId: perm.id } },
        update: {},
        create: { roleId, permissionId: perm.id },
      });
    }
  }

  const roleByName = new Map(roles.map((r) => [r.name, r]));
  const superAdminRole = roleByName.get(PlatformRole.SUPER_ADMIN)!;
  const adminRole      = roleByName.get(PlatformRole.ADMIN)!;
  const moderatorRole  = roleByName.get(PlatformRole.MODERATOR)!;
  const supportRole    = roleByName.get(PlatformRole.SUPPORT)!;
  const editorRole     = roleByName.get(PlatformRole.EDITOR)!;

  // SUPER_ADMIN: all permissions
  await assignPermissions(superAdminRole.id, ALL_PERMISSIONS);
  console.log('Super Admin permissions assigned');

  // ADMIN: everything except system.manage and impersonate
  const adminPermissions = ALL_PERMISSIONS.filter(
    (p) => p !== PERMISSIONS.System.manage && p !== PERMISSIONS.User.impersonate,
  );
  await assignPermissions(adminRole.id, adminPermissions);
  console.log('Admin permissions assigned');

  // MODERATOR: blog + comment + user read + analytics read + audit read
  const moderatorPermissions = [
    ...Object.values(PERMISSIONS.Blog),
    ...Object.values(PERMISSIONS.Comment),
    PERMISSIONS.User.read,
    PERMISSIONS.User.suspend,
    PERMISSIONS.Media.read,
    PERMISSIONS.Media.upload,
    PERMISSIONS.Analytics.read,
    PERMISSIONS.AuditLog.read,
  ];
  await assignPermissions(moderatorRole.id, moderatorPermissions);
  console.log('Moderator permissions assigned');

  // SUPPORT: read-only across most surfaces
  const supportPermissions = [
    PERMISSIONS.User.read,
    PERMISSIONS.Blog.read,
    PERMISSIONS.Comment.read,
    PERMISSIONS.Media.read,
    PERMISSIONS.Billing.read,
    PERMISSIONS.Analytics.read,
    PERMISSIONS.AuditLog.read,
    PERMISSIONS.System.read,
    PERMISSIONS.Cms.read,
  ];
  await assignPermissions(supportRole.id, supportPermissions);
  console.log('Support permissions assigned');

  // EDITOR: blog + cms + media + comment moderation
  const editorPermissions = [
    ...Object.values(PERMISSIONS.Blog),
    ...Object.values(PERMISSIONS.Cms),
    ...Object.values(PERMISSIONS.Media),
    PERMISSIONS.Comment.read,
    PERMISSIONS.Comment.moderate,
    PERMISSIONS.Comment.delete,
  ];
  await assignPermissions(editorRole.id, editorPermissions);
  console.log('Editor permissions assigned');

  // USER role: no admin permissions (regular users controlled via guards)

  // Create super admin user
  const hashedPassword = await bcrypt.hash('Admin@123', 12);
  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@admin.com' },
    update: {},
    create: {
      email: 'admin@admin.com',
      name: 'Super Admin User',
      password: hashedPassword,
      isEmailVerified: true,
      status: 'ACTIVE',
      accounts: {
        create: { provider: 'credentials', type: 'credentials' },
      },
      roles: {
        create: { roleId: superAdminRole.id },
      },
      notificationSettings: {
        create: { newBooking: true },
      },
    },
  });

  console.log('Super Admin user created:', adminUser.email);

  // Create regular admin user
  const regularAdminPassword = await bcrypt.hash('admin123', 12);
  const regularAdminUser = await prisma.user.upsert({
    where: { email: 'admin@gmail.com' },
    update: {},
    create: {
      email: 'admin@gmail.com',
      name: 'Regular Admin User',
      password: regularAdminPassword,
      isEmailVerified: true,
      status: 'ACTIVE',
      accounts: {
        create: { provider: 'credentials', type: 'credentials' },
      },
      roles: {
        create: { roleId: adminRole.id },
      },
      notificationSettings: {
        create: { newBooking: true },
      },
    },
  });

  console.log('Regular Admin user created:', regularAdminUser.email);

  // Create test user
  const testHashedPassword = await bcrypt.hash('Test@123', 12);
  const userRole = roleByName.get(PlatformRole.USER)!;
  const testUser = await prisma.user.upsert({
    where: { email: 'user@gmail.com' },
    update: {},
    create: {
      email: 'user@gmail.com',
      name: 'Test User',
      password: testHashedPassword,
      isEmailVerified: true,
      status: 'ACTIVE',
      accounts: {
        create: { provider: 'credentials', type: 'credentials' },
      },
      roles: {
        create: { roleId: userRole.id },
      },
      notificationSettings: {
        create: { newBooking: true },
      },
    },
  });

  console.log('Test user created:', testUser.email);

  // ── MedhaRank: Seed quiz categories ──
  const quizCategories = [
    { name: 'BCS',                namebn: 'বিসিএস',               icon: '🏛️', color: '#4F46E5', sortOrder: 1 },
    { name: 'English',            namebn: 'ইংরেজি',               icon: '📚', color: '#0891B2', sortOrder: 2 },
    { name: 'Math',               namebn: 'গণিত',                 icon: '🔢', color: '#DC2626', sortOrder: 3 },
    { name: 'Science',            namebn: 'বিজ্ঞান',              icon: '🔬', color: '#16A34A', sortOrder: 4 },
    { name: 'IQ',                 namebn: 'আইকিউ',                icon: '🧠', color: '#D97706', sortOrder: 5 },
    { name: 'General Knowledge',  namebn: 'সাধারণ জ্ঞান',         icon: '🌍', color: '#7C3AED', sortOrder: 6 },
    { name: 'Bangladesh Affairs', namebn: 'বাংলাদেশ বিষয়াবলি',  icon: '🇧🇩', color: '#B45309', sortOrder: 7 },
  ];

  for (const cat of quizCategories) {
    await prisma.quizCategory.upsert({
      where: { name: cat.name },
      update: { namebn: cat.namebn, icon: cat.icon, color: cat.color, sortOrder: cat.sortOrder },
      create: cat,
    });
  }
  console.log(`Quiz categories seeded: ${quizCategories.map((c) => c.name).join(', ')}`);

  console.log('\nSeeding completed successfully!');
  console.log('\nDefault Credentials:');
  console.log('   Super Admin: admin@admin.com / Admin@123');
  console.log('   Regular Admin: admin@gmail.com / admin123');
  console.log('   User: user@gmail.com / Test@123');
  console.log('\nIMPORTANT: Change these passwords in production!\n');
}

main()
  .catch((e) => {
    console.error('Seeding failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
