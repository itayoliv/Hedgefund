import { z } from "zod";
import { CONFIG } from "../config.js";
import { getAccount, getOrders, getPositions } from "../lib/alpaca.js";
import { ProposalStore } from "../lib/store.js";
import { guard, ok, type ToolModule } from "./registry.js";

const inputSchema = {
  include: z
    .array(z.enum(["account", "positions", "orders", "limits"]))
    .default(["account", "positions", "limits"])
    .describe("Which sections to return."),
  orderStatus: z.enum(["open", "closed", "all"]).default("all").describe("Which orders to list."),
  orderLimit: z.number().int().min(1).max(100).default(20).describe("How many orders to list."),
};

const tool: ToolModule = {
  name: "portfolio",
  config: {
    title: "Paper account, positions, and remaining limits",
    description:
      "The current state of the Alpaca PAPER account: cash, equity, open positions with profit and loss, recent " +
      "orders, and how much room is left under the fund's hard caps. Read this before proposing any order.",
    inputSchema,
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  handler: guard(async (args) => {
    const input = z.object(inputSchema).parse(args);
    const result: Record<string, unknown> = {
      account: "Alpaca PAPER",
      retrievedAt: new Date().toISOString(),
    };

    const positions = input.include.includes("positions") || input.include.includes("limits") ? await getPositions() : null;

    if (input.include.includes("account")) {
      const account = await getAccount();
      result.accountSummary = {
        status: account.status,
        cash: Number(account.cash),
        equity: Number(account.equity),
        buyingPower: Number(account.buying_power),
        portfolioValue: Number(account.portfolio_value),
      };
    }

    if (input.include.includes("positions") && positions) {
      result.positions = positions.map((position) => ({
        symbol: position.symbol,
        qty: Number(position.qty),
        side: position.side,
        avgEntryPrice: Number(position.avg_entry_price),
        currentPrice: Number(position.current_price),
        marketValue: Number(position.market_value),
        unrealizedPl: Number(position.unrealized_pl),
        unrealizedPlPct: Number((Number(position.unrealized_plpc) * 100).toFixed(2)),
      }));
    }

    if (input.include.includes("orders")) {
      const orders = await getOrders({ status: input.orderStatus, limit: input.orderLimit });
      result.orders = orders.map((order) => ({
        id: order.id,
        symbol: order.symbol,
        side: order.side,
        type: order.type,
        qty: Number(order.qty),
        filledQty: Number(order.filled_qty),
        limitPrice: order.limit_price ? Number(order.limit_price) : null,
        status: order.status,
        submittedAt: order.submitted_at,
        filledAt: order.filled_at,
        filledAvgPrice: order.filled_avg_price ? Number(order.filled_avg_price) : null,
      }));
    }

    if (input.include.includes("limits") && positions) {
      const placedToday = new ProposalStore().countPlacedToday();
      result.limits = {
        maxOrderUsd: CONFIG.maxOrderUsd,
        maxOpenPositions: CONFIG.maxOpenPositions,
        openPositions: positions.length,
        positionSlotsLeft: Math.max(0, CONFIG.maxOpenPositions - positions.length),
        maxOrdersPerDay: CONFIG.maxOrdersPerDay,
        ordersPlacedToday: placedToday,
        ordersLeftToday: Math.max(0, CONFIG.maxOrdersPerDay - placedToday),
        shortingAllowed: CONFIG.allowShort,
        optionsAllowed: CONFIG.allowOptions,
      };
    }

    return ok(result);
  }),
};

export default tool;
