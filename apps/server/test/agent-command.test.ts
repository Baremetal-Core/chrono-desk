import { describe, expect, it, vi } from "vitest";

vi.mock("node:os", async (orig) => ({
  ...(await orig<typeof import("node:os")>()),
  // What the systemd unit (RestrictAddressFamilies without AF_NETLINK) does to os.networkInterfaces().
  networkInterfaces: () => {
    throw new Error("uv_interface_addresses returned Unknown system error 97");
  },
}));

describe("lanIp in the systemd sandbox", () => {
  it("falls back to the kernel's source address instead of failing", async () => {
    const { lanIp } = await import("../src/agentCommand.js");
    const ip = await lanIp();
    expect(ip === null || /^\d+\.\d+\.\d+\.\d+$/.test(ip)).toBe(true);
    expect(ip).not.toMatch(/^127\./);
  });
});
