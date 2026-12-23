import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigManager } from '../../src/config/loader.js';
import {
  classifyPlaneDeadline,
  formatPlaneUrgencyBadge,
  PlaneService,
} from '../../src/integrations/plane.js';

describe('Plane Integration & Deadline Classification', () => {
  it('classifies deadlines accurately into overdue, today, soon, normal, and none', () => {
    expect(classifyPlaneDeadline('2026-12-20', '2026-12-24', 2)).toEqual({
      daysUntilDeadline: -4,
      urgency: 'overdue',
    });
    expect(classifyPlaneDeadline('2026-12-24', '2026-12-24', 2)).toEqual({
      daysUntilDeadline: 0,
      urgency: 'today',
    });
    expect(classifyPlaneDeadline('2026-12-26', '2026-12-24', 2)).toEqual({
      daysUntilDeadline: 2,
      urgency: 'soon',
    });
    expect(classifyPlaneDeadline('2026-12-30', '2026-12-24', 2)).toEqual({
      daysUntilDeadline: 6,
      urgency: 'normal',
    });
    expect(classifyPlaneDeadline(null, '2026-12-24', 2)).toEqual({
      daysUntilDeadline: null,
      urgency: 'none',
    });
  });

  it('filters Plane tasks by owner user_id, excludes done/cancelled, and separates started vs urgent deadlines', async () => {
    const configManager = new ConfigManager(resolve(process.cwd(), 'config'));
    const ownerPlaneId = configManager.get().rhythm.plane.user_id;

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes('/states/')) {
        return new Response(
          JSON.stringify({
            results: [
              { id: 'st-started', name: 'In Progress', group: 'started' },
              { id: 'st-todo', name: 'Todo', group: 'unstarted' },
              { id: 'st-done', name: 'Done', group: 'completed' },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/labels/')) {
        return new Response(JSON.stringify({ results: [{ id: 'lb-1', name: 'Banner' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/work-items/')) {
        return new Response(
          JSON.stringify({
            results: [
              {
                id: 'item-1',
                sequence_id: 101,
                name: 'Banner Campaign Nataru',
                state: 'st-started',
                assignees: [{ id: ownerPlaneId }],
                target_date: '2026-12-24',
                priority: 'high',
                labels: ['lb-1'],
              },
              {
                id: 'item-2',
                sequence_id: 102,
                name: 'Feed Promo PO Figure',
                state: 'st-todo',
                assignees: [ownerPlaneId],
                target_date: '2026-12-23',
                priority: 'urgent',
                labels: [],
              },
              {
                id: 'item-3',
                sequence_id: 103,
                name: 'Tugas Selesai Lama',
                state: 'st-done',
                assignees: [ownerPlaneId],
                target_date: '2026-12-20',
                priority: 'low',
                labels: [],
              },
              {
                id: 'item-4',
                sequence_id: 104,
                name: 'Tugas Orang Lain',
                state: 'st-started',
                assignees: ['someone-else-id'],
                target_date: '2026-12-24',
                priority: 'high',
                labels: [],
              },
              {
                id: 'item-5',
                sequence_id: 105,
                name: 'Backlog Bulan Depan',
                state: 'st-todo',
                assignees: [ownerPlaneId],
                target_date: '2027-01-15',
                priority: 'medium',
                labels: [],
              },
            ],
            next_page_results: false,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('Not Found', { status: 404 });
    };

    const service = new PlaneService(configManager, 'plane_api_mock_key', mockFetch);
    expect(service.isConfigured()).toBe(true);

    const summary = await service.getSummary({
      forceRefresh: true,
      now: new Date('2026-12-24T03:00:00Z'), // 10:00 WIB
    });

    expect(summary.totalOpen).toBe(3);
    expect(summary.started).toHaveLength(1);
    expect(summary.started[0]?.title).toBe('Banner Campaign Nataru');
    expect(summary.started[0]?.labels).toEqual(['Banner']);
    expect(summary.urgentDeadlines).toHaveLength(2);
    expect(summary.urgentDeadlines[0]?.urgency).toBe('overdue');
    expect(summary.urgentDeadlines[1]?.urgency).toBe('today');
    expect(summary.otherOpen).toHaveLength(1);
    const firstUrgent = summary.urgentDeadlines[0];
    expect(firstUrgent).toBeDefined();
    if (firstUrgent) {
      expect(formatPlaneUrgencyBadge(firstUrgent)).toContain('OVERDUE');
    }
  });
});
