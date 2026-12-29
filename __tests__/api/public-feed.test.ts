/** @jest-environment node */
import { mockPrisma, mockUser, mockCook, mockDish, resetMockPrisma } from "../helpers/prismaMock";
import { makeReq, readBody } from "../helpers/request";

jest.mock("@/lib/db", () => ({ prisma: mockPrisma }));

import { GET as listGet } from "@/app/api/dishes/route";
import { GET as oneGet } from "@/app/api/dishes/[id]/route";
import { GET as boundsGet } from "@/app/api/dishes/bounds/route";
import { isGatedRoute, isPublicFeedRoute } from "@/lib/public-feed";

// A dish with precise coordinates, so the tests can prove the API
// approximates them (40.7128 -> 40.71, -74.006 -> -74.01).
const preciseDish = {
  ...mockDish,
  latitude: 40.7128,
  longitude: -74.006,
  address: "123 Main St",
  cookId: "cook-1",
};

describe("public feed preview (B3)", () => {
  beforeEach(() => {
    resetMockPrisma();
  });

  describe("anonymous visitors can list dishes", () => {
    it("GET /api/dishes returns dishes without the exact address and with approximate coordinates", async () => {
      mockPrisma.dish.findMany.mockResolvedValue([preciseDish]);
      mockPrisma.dish.count.mockResolvedValue(1);

      const res = await listGet(makeReq("/api/dishes"));
      const body = await readBody(res);

      expect(res.status).toBe(200);
      expect(body.dishes).toHaveLength(1);
      const [dish] = body.dishes;
      expect(dish.title).toBe("Mum's Biryani");
      // The exact pickup address is never served to anonymous visitors.
      expect(dish.address).toBeNull();
      // Coordinates are approximated for the map, not precise.
      expect(dish.latitude).toBe(40.71);
      expect(dish.longitude).toBe(-74.01);
      expect(dish.latitude).not.toBe(40.7128);
      expect(dish.longitude).not.toBe(-74.006);
    });

    it("GET /api/dishes shows the exact address to the dish's cook", async () => {
      mockPrisma.dish.findMany.mockResolvedValue([preciseDish]);
      mockPrisma.dish.count.mockResolvedValue(1);

      const res = await listGet(makeReq("/api/dishes", { user: mockCook }));
      const body = await readBody(res);

      expect(res.status).toBe(200);
      expect(body.dishes[0].address).toBe("123 Main St");
      // The cook gets the EXACT pin, not the approximate one: the edit
      // form pre-fills from these coordinates, and a rounded pin would
      // drag the dish ~1 km on every save. Everyone else still gets
      // approximate coordinates (see the anonymous tests above).
      expect(body.dishes[0].latitude).toBe(40.7128);
      expect(body.dishes[0].longitude).toBe(-74.006);
    });
  });

  describe("anonymous visitors can view one dish", () => {
    it("GET /api/dishes/[id] hides the exact address from anonymous visitors", async () => {
      mockPrisma.dish.findUnique.mockResolvedValue(preciseDish);

      const res = await oneGet(makeReq("/api/dishes/dish-1"), {
        params: Promise.resolve({ id: "dish-1" }),
      });
      const body = await readBody(res);

      expect(res.status).toBe(200);
      expect(body.title).toBe("Mum's Biryani");
      expect(body.address).toBeNull();
      expect(body.latitude).toBe(40.71);
      expect(body.longitude).toBe(-74.01);
    });

    it("GET /api/dishes/[id] reveals the exact address to a swap participant", async () => {
      mockPrisma.dish.findUnique.mockResolvedValue({
        ...preciseDish,
        swaps: [{ buyerId: "user-1", buyer: { id: "user-1", name: "Test User", avatar: null } }],
      });

      const res = await oneGet(makeReq("/api/dishes/dish-1", { user: mockUser }), {
        params: Promise.resolve({ id: "dish-1" }),
      });
      const body = await readBody(res);

      expect(res.status).toBe(200);
      expect(body.address).toBe("123 Main St");
    });

    it("GET /api/dishes/[id] hides the exact address from other signed-in users", async () => {
      mockPrisma.dish.findUnique.mockResolvedValue({
        ...preciseDish,
        swaps: [{ buyerId: "user-1", buyer: { id: "user-1", name: "Test User", avatar: null } }],
      });

      const otherUser = { ...mockUser, id: "user-2", name: "Other User" };
      const res = await oneGet(makeReq("/api/dishes/dish-1", { user: otherUser }), {
        params: Promise.resolve({ id: "dish-1" }),
      });
      const body = await readBody(res);

      expect(res.status).toBe(200);
      expect(body.address).toBeNull();
      expect(body.latitude).toBe(40.71);
      expect(body.longitude).toBe(-74.01);
    });
  });

  describe("anonymous visitors can load the map", () => {
    it("GET /api/dishes/bounds returns dishes without the exact address and with approximate coordinates", async () => {
      mockPrisma.dish.findMany.mockResolvedValue([preciseDish]);

      const res = await boundsGet(
        makeReq("/api/dishes/bounds?north=40.72&south=40.70&east=-73.99&west=-74.01"),
      );
      const body = await readBody(res);

      expect(res.status).toBe(200);
      expect(body.count).toBe(1);
      expect(body.dishes).toHaveLength(1);
      expect(body.dishes[0].address).toBeNull();
      expect(body.dishes[0].latitude).toBe(40.71);
      expect(body.dishes[0].longitude).toBe(-74.01);
    });
  });

  describe("gated pages stay gated", () => {
    it("keeps /post, /swaps, /notifications and /profile out of the public feed routes", () => {
      for (const route of ["/post", "/swaps", "/notifications", "/profile"]) {
        expect(isPublicFeedRoute(route)).toBe(false);
        expect(isGatedRoute(route)).toBe(true);
      }
      expect(isPublicFeedRoute("/")).toBe(true);
      expect(isPublicFeedRoute("/feed")).toBe(true);
    });
  });
});
