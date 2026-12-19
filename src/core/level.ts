import { z } from 'zod';
import { LIMITS } from './constants';

/**
 * Map format, version 1. One schema is shared by the game, the editor,
 * the submission Worker, the build and CI, and it is published as JSON Schema
 * at /schema/level.schema.json.
 */

export const LEVEL_ID_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/;
/** GitHub usernames: alphanumerics and single hyphens, max 39 chars. */
export const GITHUB_HANDLE_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;

/** Printable text without control characters or angle brackets. */
const SAFE_TEXT = /^[^\p{Cc}<>]*$/u;

const plainText = (max: number) =>
  z.string().trim().max(max).regex(SAFE_TEXT, 'must not contain control characters or < >');

const int = (min: number, max: number) => z.int().min(min).max(max);

export const SpeedSchema = z
  .strictObject({
    start: int(LIMITS.minSpeed, LIMITS.maxSpeed).describe('Starting speed, px/s (classic is 180)'),
    max: int(LIMITS.minSpeed, LIMITS.maxSpeed).describe('Top speed, px/s'),
    rampPerSec: z
      .number()
      .min(0)
      .max(LIMITS.maxRampPerSec)
      .describe('Speed gained per second, px/s²'),
  })
  .refine((s) => s.max >= s.start, { message: 'max must be ≥ start', path: ['max'] });

export const ThemeSchema = z.strictObject({
  sky: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'must be a #rrggbb colour')
    .describe('Background colour behind the clouds'),
});

const entityX = int(LIMITS.firstEntityX, LIMITS.maxLength).describe('Distance from the start, px');

export const PaperSchema = z.strictObject({ type: z.literal('paper'), x: entityX });
export const ChiliSchema = z.strictObject({ type: z.literal('chili'), x: entityX });
export const PlungerSchema = z.strictObject({
  type: z.literal('plunger'),
  x: entityX,
  arc: z
    .enum(['low', 'high'])
    .describe('low: lands right where you are, jump over it. high: leaps over your head.'),
});

export const EntitySchema = z.discriminatedUnion('type', [PaperSchema, ChiliSchema, PlungerSchema]);

export const SubmissionSchema = z.strictObject({
  sig: z
    .string()
    .regex(/^[A-Za-z0-9_-]{86}$/, 'must be a base64url Ed25519 signature')
    .describe('Issued by the map submission service after a solved captcha'),
  keyId: z.string().regex(/^[a-z0-9-]{1,32}$/),
  issuedAt: z.iso.datetime(),
});

const common = {
  $schema: z.string().optional(),
  schemaVersion: z.literal(1),
  id: z
    .string()
    .regex(LEVEL_ID_PATTERN, '3–40 chars: lowercase letters, digits and inner hyphens')
    .describe('Unique id; must match the file name'),
  name: plainText(40).min(1),
  author: z.string().regex(GITHUB_HANDLE_PATTERN, 'must be a GitHub username'),
  description: plainText(200).default(''),
  theme: ThemeSchema,
  submission: SubmissionSchema.optional(),
};

export const CourseLevelSchema = z
  .strictObject({
    ...common,
    mode: z.literal('course'),
    length: int(LIMITS.minLength, LIMITS.maxLength).describe('Distance to the finish flag, px'),
    speed: SpeedSchema,
    entities: z.array(EntitySchema).max(LIMITS.maxEntities),
  })
  .superRefine((level, ctx) => {
    let prev = -Infinity;
    let prevChili = -Infinity;
    const seen = new Set<string>();
    level.entities.forEach((e, i) => {
      if (e.type === 'chili') {
        if (e.x - prevChili < LIMITS.minChiliSpacing) {
          ctx.addIssue({
            code: 'custom',
            message: `chilis must be at least ${LIMITS.minChiliSpacing}px apart`,
            path: ['entities', i, 'x'],
          });
        }
        prevChili = e.x;
      }
      if (e.x < prev) {
        ctx.addIssue({
          code: 'custom',
          message: 'entities must be sorted by x',
          path: ['entities', i, 'x'],
        });
      }
      prev = e.x;
      const key = `${e.type}@${e.x}`;
      if (seen.has(key)) {
        ctx.addIssue({
          code: 'custom',
          message: `duplicate ${e.type} at x ${e.x}`,
          path: ['entities', i],
        });
      }
      seen.add(key);
      if (e.x > level.length - LIMITS.finishClearance) {
        ctx.addIssue({
          code: 'custom',
          message: `must be at least ${LIMITS.finishClearance}px before the finish (${level.length})`,
          path: ['entities', i, 'x'],
        });
      }
    });
  });

/** Random endless mode, reserved for the official Classic map. */
export const EndlessLevelSchema = z.strictObject({
  ...common,
  mode: z.literal('endless'),
  speed: SpeedSchema,
  spawn: z.strictObject({
    everyTicks: int(1, 600),
    chance: z.number().min(0).max(1),
    chiliChance: z.number().min(0).max(1),
    minGapTicks: int(0, 600),
  }),
});

export const LevelSchema = z.discriminatedUnion('mode', [CourseLevelSchema, EndlessLevelSchema]);

export type Speed = z.infer<typeof SpeedSchema>;
export type Entity = z.infer<typeof EntitySchema>;
export type EntityType = Entity['type'];
export type CourseLevel = z.infer<typeof CourseLevelSchema>;
export type EndlessLevel = z.infer<typeof EndlessLevelSchema>;
export type Level = z.infer<typeof LevelSchema>;
export type Submission = z.infer<typeof SubmissionSchema>;

export interface LevelIssue {
  path: string;
  message: string;
}

export type ParseResult<T> = { ok: true; level: T } | { ok: false; issues: LevelIssue[] };

function toIssues(error: z.ZodError): LevelIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join('.') || '(root)',
    message: issue.message,
  }));
}

export function parseLevel(input: unknown): ParseResult<Level> {
  const result = LevelSchema.safeParse(input);
  return result.success
    ? { ok: true, level: result.data }
    : { ok: false, issues: toIssues(result.error) };
}

export function parseCourse(input: unknown): ParseResult<CourseLevel> {
  const result = CourseLevelSchema.safeParse(input);
  return result.success
    ? { ok: true, level: result.data }
    : { ok: false, issues: toIssues(result.error) };
}

/** JSON Schema for editors and docs (refinements such as ordering are checked by the code above). */
export function levelJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(LevelSchema, { target: 'draft-2020-12', io: 'input' }) as Record<
    string,
    unknown
  >;
}
