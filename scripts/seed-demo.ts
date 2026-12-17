/**
 * Seeds an 8-person Secret Santa demo event with couple exclusions and wishlists.
 * Supports `--dry-run` (in-memory verification without AWS) or live mode against `amplify_outputs.json`.
 * Never hardcodes or commits real credentials; reads `DEMO_USER_PASSWORD` from environment.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Amplify, type ResourcesConfig } from 'aws-amplify';
import { fetchAuthSession, signIn, signOut, signUp } from 'aws-amplify/auth';
import { generateClient } from 'aws-amplify/data';
import type { Schema } from '../amplify/data/resource';
import { createInMemoryAdapters } from '../amplify/functions/_shared/adapters/inMemoryAdapters';
import {
  CryptoIdGenerator,
  SystemClock,
} from '../amplify/functions/_shared/adapters/systemAdapters';
import { InMemoryLogSink, StructuredLogger } from '../amplify/functions/_shared/logger';
import { EventService } from '../amplify/functions/_shared/services/eventService';
import { ExclusionService } from '../amplify/functions/_shared/services/exclusionService';
import { JoinService } from '../amplify/functions/_shared/services/joinService';

interface DemoParticipant {
  readonly email: string;
  readonly displayName: string;
  readonly city: string;
  readonly wishlistTitle: string;
  readonly approxPrice: number;
}

const DEMO_PARTICIPANTS: readonly DemoParticipant[] = [
  {
    email: 'demo-alice@example.com',
    displayName: 'Alice (Seattle)',
    city: 'Seattle, WA',
    wishlistTitle: 'Chemex Pour-Over Coffee Maker',
    approxPrice: 38,
  },
  {
    email: 'demo-bob@example.com',
    displayName: 'Bob (Seattle)',
    city: 'Seattle, WA',
    wishlistTitle: 'Wool Trail Running Socks',
    approxPrice: 24,
  },
  {
    email: 'demo-carol@example.com',
    displayName: 'Carol (Austin)',
    city: 'Austin, TX',
    wishlistTitle: 'Hot Sauce Tasting Flight',
    approxPrice: 32,
  },
  {
    email: 'demo-dave@example.com',
    displayName: 'Dave (Austin)',
    city: 'Austin, TX',
    wishlistTitle: 'Mechanical Keycap Puller & Desk Mat',
    approxPrice: 28,
  },
  {
    email: 'demo-eve@example.com',
    displayName: 'Eve (Boston)',
    city: 'Boston, MA',
    wishlistTitle: 'Hardcover Sci-Fi Anthology',
    approxPrice: 30,
  },
  {
    email: 'demo-frank@example.com',
    displayName: 'Frank (Boston)',
    city: 'Boston, MA',
    wishlistTitle: 'Insulated Travel Mug',
    approxPrice: 34,
  },
  {
    email: 'demo-grace@example.com',
    displayName: 'Grace (Denver)',
    city: 'Denver, CO',
    wishlistTitle: 'Ceramic Matcha Whisk Set',
    approxPrice: 36,
  },
  {
    email: 'demo-heidi@example.com',
    displayName: 'Heidi (Chicago)',
    city: 'Chicago, IL',
    wishlistTitle: 'Cozy Fleece Throw Blanket',
    approxPrice: 35,
  },
];

async function runDryRun(): Promise<void> {
  const clock = new SystemClock();
  const ids = new CryptoIdGenerator();
  const logger = new StructuredLogger(new InMemoryLogSink(), () => clock.now());
  const ports = createInMemoryAdapters(clock);

  const eventService = new EventService(ports.eventStore, ports.memberStore, ids, clock, logger);
  const joinService = new JoinService(
    ports.eventStore,
    ports.memberStore,
    ports.rateLimiter,
    clock,
    logger,
  );
  const exclusionService = new ExclusionService(
    ports.eventStore,
    ports.memberStore,
    ports.exclusionStore,
    clock,
    logger,
  );

  const host = DEMO_PARTICIPANTS[0];
  if (!host) throw new Error('Missing host participant');

  const created = await eventService.createEvent('demo-sub-0', {
    name: 'Cross-City Christmas 2026',
    budgetAmount: 40,
    currency: 'USD',
    exchangeDate: '2026-12-25',
    defaultPrivacyLevel: 'BALANCED',
    avoidMutualPairs: true,
    displayName: host.displayName,
  });

  for (let i = 0; i < DEMO_PARTICIPANTS.length; i++) {
    const p = DEMO_PARTICIPANTS[i];
    if (!p) continue;
    const sub = `demo-sub-${String(i)}`;
    if (i > 0) {
      await joinService.joinEvent(sub, {
        inviteCode: created.inviteCode,
        displayName: p.displayName,
      });
    }
    await ports.wishlistStore.putWishlist({
      eventId: created.eventId,
      ownerSub: sub,
      items: [
        {
          title: p.wishlistTitle,
          url: 'https://example.com/gift-idea',
          approxPrice: p.approxPrice,
        },
      ],
      shippingNote: `Deliver to ${p.displayName} in ${p.city}`,
      updatedAt: clock.now().toISOString(),
    });
  }

  // 3 couple exclusions: (0,1), (2,3), (4,5)
  for (const [a, b] of [
    ['demo-sub-0', 'demo-sub-1'],
    ['demo-sub-2', 'demo-sub-3'],
    ['demo-sub-4', 'demo-sub-5'],
  ] as const) {
    await exclusionService.addRule('demo-sub-0', {
      eventId: created.eventId,
      memberA: a,
      memberB: b,
    });
  }

  console.log(
    JSON.stringify(
      {
        mode: 'dry-run',
        eventId: created.eventId,
        inviteCode: created.inviteCode,
        participants: DEMO_PARTICIPANTS.length,
        exclusions: 3,
        status: created.status,
      },
      null,
      2,
    ),
  );
}

async function ensureConfirmedUser(
  userPoolId: string,
  email: string,
  password: string,
): Promise<string> {
  try {
    await signUp({ username: email, password, options: { userAttributes: { email } } });
    execFileSync(
      'aws',
      ['cognito-idp', 'admin-confirm-sign-up', '--user-pool-id', userPoolId, '--username', email],
      { stdio: 'pipe' },
    );
  } catch {
    // User already exists or already confirmed.
  }

  await signOut();
  await signIn({ username: email, password });
  const session = await fetchAuthSession();
  const sub = session.tokens?.idToken?.payload.sub;
  if (typeof sub !== 'string' || !sub) {
    throw new Error(`Could not resolve Cognito sub for ${email}`);
  }
  return sub;
}

async function runLiveSeed(): Promise<void> {
  const outputsPath = join(process.cwd(), 'amplify_outputs.json');
  if (!existsSync(outputsPath)) {
    throw new Error('amplify_outputs.json not found. Run `npx ampx sandbox` first.');
  }

  const password = process.env.DEMO_USER_PASSWORD;
  if (!password || password.length < 8) {
    throw new Error('Set DEMO_USER_PASSWORD (>= 8 chars) in your environment before live seeding.');
  }

  const outputs = JSON.parse(readFileSync(outputsPath, 'utf8')) as ResourcesConfig & {
    auth?: { user_pool_id?: string };
  };
  const userPoolId = outputs.auth?.user_pool_id;
  if (!userPoolId) {
    throw new Error('Missing auth.user_pool_id in amplify_outputs.json');
  }

  Amplify.configure(outputs);
  const client = generateClient<Schema>();

  const subs: string[] = [];
  const host = DEMO_PARTICIPANTS[0];
  if (!host) throw new Error('Missing host participant');

  const hostSub = await ensureConfirmedUser(userPoolId, host.email, password);
  subs.push(hostSub);

  const created = await client.mutations.createEvent({
    name: 'Cross-City Christmas 2026',
    budgetAmount: 40,
    currency: 'USD',
    exchangeDate: '2026-12-25',
    defaultPrivacyLevel: 'BALANCED',
    avoidMutualPairs: true,
    displayName: host.displayName,
  });

  const eventId = created.data?.eventId;
  const inviteCode = created.data?.inviteCode;
  if (!created.data?.ok || !eventId || !inviteCode) {
    throw new Error(created.data?.errorMessage ?? 'Failed to create seeded event');
  }

  await client.models.Wishlist.create({
    eventId,
    ownerSub: hostSub,
    items: JSON.stringify([
      {
        title: host.wishlistTitle,
        url: 'https://example.com/gift-idea',
        approxPrice: host.approxPrice,
      },
    ]),
    shippingNote: `Deliver to ${host.displayName} in ${host.city}`,
  });

  for (let i = 1; i < DEMO_PARTICIPANTS.length; i++) {
    const p = DEMO_PARTICIPANTS[i];
    if (!p) continue;
    const sub = await ensureConfirmedUser(userPoolId, p.email, password);
    subs.push(sub);

    await client.mutations.joinEvent({
      inviteCode,
      displayName: p.displayName,
    });
    await client.models.Wishlist.create({
      eventId,
      ownerSub: sub,
      items: JSON.stringify([
        {
          title: p.wishlistTitle,
          url: 'https://example.com/gift-idea',
          approxPrice: p.approxPrice,
        },
      ]),
      shippingNote: `Deliver to ${p.displayName} in ${p.city}`,
    });
  }

  // Re-authenticate as organizer to add 3 couple exclusions
  await ensureConfirmedUser(userPoolId, host.email, password);
  for (const [idxA, idxB] of [
    [0, 1],
    [2, 3],
    [4, 5],
  ] as const) {
    const memberA = subs[idxA];
    const memberB = subs[idxB];
    if (memberA && memberB) {
      await client.mutations.addExclusion({ eventId, memberA, memberB });
    }
  }
  await signOut();

  console.log(
    JSON.stringify(
      {
        mode: 'live',
        eventId,
        inviteCode,
        organizerEmail: host.email,
        participants: DEMO_PARTICIPANTS.map((p) => p.email),
        exclusions: 3,
      },
      null,
      2,
    ),
  );
}

const isDryRun = process.argv.includes('--dry-run');
void (isDryRun ? runDryRun() : runLiveSeed()).catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
