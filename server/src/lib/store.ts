import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { ensureStateDir } from "./paths.js";

export type ProposalStatus = "pending" | "placed" | "locked";

export type Proposal = {
  id: string;
  symbol: string;
  side: "buy" | "sell";
  qty: number;
  limitPrice: number;
  notional: number;
  thesisNote: string;
  /** Salted hash of the confirmation code. The code itself is never stored. */
  codeHash: string;
  codeSalt: string;
  attempts: number;
  status: ProposalStatus;
  createdAt: string;
  expiresAt: string;
  placedAt?: string;
  orderId?: string;
};

type StateFile = { proposals: Proposal[] };

/**
 * Pending order proposals and the daily order count.
 *
 * Kept outside the brain vault: this is runtime state, not research, and it
 * holds code hashes that have no business being synced to Obsidian.
 */
export class ProposalStore {
  private readonly file: string;

  constructor(filePath?: string) {
    this.file = filePath ?? path.join(ensureStateDir(), "proposals.json");
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
  }

  private read(): StateFile {
    if (!fs.existsSync(this.file)) return { proposals: [] };
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, "utf8")) as StateFile;
      return { proposals: parsed.proposals ?? [] };
    } catch {
      return { proposals: [] };
    }
  }

  private write(state: StateFile): void {
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), "utf8");
    fs.renameSync(tmp, this.file);
  }

  create(input: {
    symbol: string;
    side: "buy" | "sell";
    qty: number;
    limitPrice: number;
    thesisNote: string;
    ttlMinutes: number;
  }): { proposal: Proposal; code: string } {
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
    const codeSalt = crypto.randomBytes(16).toString("hex");
    const now = new Date();

    const proposal: Proposal = {
      id: `prop_${crypto.randomBytes(8).toString("hex")}`,
      symbol: input.symbol,
      side: input.side,
      qty: input.qty,
      limitPrice: input.limitPrice,
      notional: Number((input.qty * input.limitPrice).toFixed(2)),
      thesisNote: input.thesisNote,
      codeHash: hashCode(code, codeSalt),
      codeSalt,
      attempts: 0,
      status: "pending",
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + input.ttlMinutes * 60_000).toISOString(),
    };

    const state = this.read();
    state.proposals.push(proposal);
    this.write(state);
    return { proposal, code };
  }

  get(id: string): Proposal | undefined {
    return this.read().proposals.find((p) => p.id === id);
  }

  private update(id: string, apply: (p: Proposal) => void): Proposal | undefined {
    const state = this.read();
    const proposal = state.proposals.find((p) => p.id === id);
    if (!proposal) return undefined;
    apply(proposal);
    this.write(state);
    return proposal;
  }

  recordFailedAttempt(id: string, maxAttempts: number): Proposal | undefined {
    return this.update(id, (p) => {
      p.attempts += 1;
      if (p.attempts >= maxAttempts) p.status = "locked";
    });
  }

  markPlaced(id: string, orderId: string): Proposal | undefined {
    return this.update(id, (p) => {
      p.status = "placed";
      p.placedAt = new Date().toISOString();
      p.orderId = orderId;
    });
  }

  /** Orders placed through this gate today, in the given time zone offset-free UTC date. */
  countPlacedToday(now = new Date()): number {
    const today = now.toISOString().slice(0, 10);
    return this.read().proposals.filter((p) => p.status === "placed" && p.placedAt?.startsWith(today)).length;
  }

  listPending(now = new Date()): Proposal[] {
    return this.read().proposals.filter((p) => p.status === "pending" && new Date(p.expiresAt) > now);
  }
}

export function hashCode(code: string, salt: string): string {
  return crypto.createHash("sha256").update(`${salt}:${code}`).digest("hex");
}

/** Constant-time comparison, so a wrong code leaks nothing through timing. */
export function codeMatches(code: string, proposal: Pick<Proposal, "codeHash" | "codeSalt">): boolean {
  const candidate = Buffer.from(hashCode(code, proposal.codeSalt), "hex");
  const expected = Buffer.from(proposal.codeHash, "hex");
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}
