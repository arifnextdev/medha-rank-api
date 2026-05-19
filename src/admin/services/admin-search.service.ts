import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export interface SearchResult {
  type: 'user' | 'blog' | 'role';
  id: string;
  label: string;
  sublabel?: string;
  url: string;
}

@Injectable()
export class AdminSearchService {
  constructor(private readonly prisma: PrismaService) {}

  async search(query: string, limit = 5): Promise<{ results: SearchResult[]; total: number }> {
    if (!query || query.trim().length < 2) {
      return { results: [], total: 0 };
    }

    const q = query.trim();
    const take = Math.min(limit, 20);

    const [users, blogs, roles] = await Promise.all([
      this.prisma.user.findMany({
        where: {
          deletedAt: null,
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
          ],
        },
        take,
        select: { id: true, name: true, email: true, status: true },
      }),
      this.prisma.blog.findMany({
        where: {
          deletedAt: null,
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { slug: { contains: q, mode: 'insensitive' } },
          ],
        },
        take,
        select: { id: true, title: true, slug: true, status: true },
      }),
      this.prisma.role.findMany({
        where: { name: { contains: q, mode: 'insensitive' } },
        take,
        select: { id: true, name: true, description: true },
      }),
    ]);

    const results: SearchResult[] = [
      ...users.map((u) => ({
        type: 'user' as const,
        id: u.id,
        label: u.name ?? u.email,
        sublabel: u.email,
        url: `/admin/users/${u.id}`,
      })),
      ...blogs.map((b) => ({
        type: 'blog' as const,
        id: b.id,
        label: b.title,
        sublabel: b.slug,
        url: `/admin/blogs/${b.id}`,
      })),
      ...roles.map((r) => ({
        type: 'role' as const,
        id: r.id,
        label: r.name,
        sublabel: r.description ?? undefined,
        url: `/admin/roles/${r.id}`,
      })),
    ];

    return { results, total: results.length };
  }
}
