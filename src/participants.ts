import type { CursorPageOptions } from './pagination.js';
import { fetchAllCursorItems } from './pagination.js';
import type { Participant } from './model.js';

export interface ParticipantPageItem {
  id: string;
  label: string;
  isBot: boolean;
}

export interface ParticipantPageSource {
  name: string;
  fetchPage(options: CursorPageOptions): Promise<readonly ParticipantPageItem[]>;
}

export async function collectParticipants(sources: readonly ParticipantPageSource[]): Promise<Participant[]> {
  const participants = new Map<string, Participant>();

  for (const source of sources) {
    const sourceUsers = await fetchAllCursorItems((options) => source.fetchPage(options));
    for (const user of sourceUsers) {
      const existing = participants.get(user.id);
      if (existing === undefined) {
        participants.set(user.id, {
          id: user.id,
          label: user.label,
          isBot: user.isBot,
          sources: [source.name],
        });
      } else if (!existing.sources.includes(source.name)) {
        existing.sources.push(source.name);
      }
    }
  }

  return [...participants.values()];
}
