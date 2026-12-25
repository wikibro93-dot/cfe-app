/** @jest-environment node */
import { POST as createPost } from "@/app/api/dishes/route";
import { PUT as updateDish } from "@/app/api/dishes/[id]/route";
import { mockPrisma, mockUser, mockDish, mockCook, resetMockPrisma } from "../helpers/prismaMock";
import { makeReq, readBody } from "../helpers/request";
import { getDishImages, firstDishImage, normalizeDishImages, validateDishImages } from "@/lib/dish-images";

jest.mock("@/lib/db", () => {
  const { mockPrisma } = require("../helpers/prismaMock");
  return { prisma: mockPrisma };
});

const PHOTOS = [
  "https://res.cloudinary.com/demo/image/upload/1.jpg",
  "https://res.cloudinary.com/demo/image/upload/2.jpg",
  "https://res.cloudinary.com/demo/image/upload/3.jpg",
];
const FUTURE_FROM = new Date(Date.now() + 3600000).toISOString();
const FUTURE_TO = new Date(Date.now() + 7200000).toISOString();

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    title: "Multi Photo Biryani",
    servings: 4,
    category: "MAIN_COURSE",
    priceCredits: 8,
    pickupFrom: FUTURE_FROM,
    pickupTo: FUTURE_TO, latitude: 24.86, longitude: 67.001,
    image: PHOTOS[0],
    images: PHOTOS,
    ...overrides,
  };
}

describe("dish-images helpers", () => {
  it("returns the legacy image when no images list exists", () => {
    expect(getDishImages({ image: PHOTOS[0], images: [] })).toEqual([PHOTOS[0]]);
    expect(getDishImages({ image: PHOTOS[0] })).toEqual([PHOTOS[0]]);
    expect(firstDishImage({ image: PHOTOS[0], images: [] })).toBe(PHOTOS[0]);
  });

  it("prefers the images list and caps it at 4", () => {
    const five = [...PHOTOS, "https://res.cloudinary.com/demo/image/upload/4.jpg", "https://res.cloudinary.com/demo/image/upload/5.jpg"];
    expect(normalizeDishImages(five, PHOTOS[0])).toEqual([...PHOTOS, "https://res.cloudinary.com/demo/image/upload/4.jpg"]);
    expect(getDishImages({ image: PHOTOS[0], images: PHOTOS })).toEqual(PHOTOS);
  });

  it("drops blanks and duplicates", () => {
    expect(normalizeDishImages([PHOTOS[0], "  ", PHOTOS[0], PHOTOS[1]], null)).toEqual([PHOTOS[0], PHOTOS[1]]);
  });

  it("rejects more than 4 photos", () => {
    expect(validateDishImages(["a", "b", "c", "d", "e"])).toMatch(/up to 4/);
    expect(validateDishImages(PHOTOS)).toBeNull();
  });
});

describe("POST /api/dishes with multiple photos", () => {
  beforeEach(() => resetMockPrisma());

  it("stores up to 4 photos in order, first photo as image", async () => {
    mockPrisma.dish.findUnique.mockResolvedValue({
      ...mockDish,
      id: "dish-1",
      image: PHOTOS[0],
      images: PHOTOS,
      cook: mockCook,
    });
    const res = await createPost(makeReq("/api/dishes", { method: "POST", body: validBody(), user: mockUser }));
    expect(res.status).toBe(201);
    const body = await readBody(res);
    expect(body.images).toEqual(PHOTOS);
    expect(body.image).toBe(PHOTOS[0]);
    expect(mockPrisma.dish.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ images: PHOTOS, image: PHOTOS[0] }) })
    );
  });

  it("keeps the single-photo path working", async () => {
    mockPrisma.dish.findUnique.mockResolvedValue({
      ...mockDish,
      id: "dish-1",
      image: PHOTOS[0],
      images: [PHOTOS[0]],
      cook: mockCook,
    });
    const res = await createPost(
      makeReq("/api/dishes", { method: "POST", body: validBody({ images: undefined }), user: mockUser })
    );
    expect(res.status).toBe(201);
    expect(mockPrisma.dish.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ images: [PHOTOS[0]], image: PHOTOS[0] }) })
    );
  });

  it("stores an empty photo list when no photo is supplied", async () => {
    const res = await createPost(
      makeReq("/api/dishes", { method: "POST", body: validBody({ image: undefined, images: [] }), user: mockUser })
    );
    expect(res.status).toBe(201); expect(mockPrisma.dish.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ images: [], image: null }) }));
  });

  it("rejects more than 4 photos", async () => {
    const res = await createPost(
      makeReq("/api/dishes", {
        method: "POST",
        body: validBody({ images: [...PHOTOS, "https://res.cloudinary.com/demo/image/upload/4.jpg", "https://res.cloudinary.com/demo/image/upload/5.jpg"] }),
        user: mockUser,
      })
    );
    expect(res.status).toBe(400);
  });
});

describe("PUT /api/dishes/[id] with multiple photos", () => {
  beforeEach(() => resetMockPrisma());
  const params = { params: Promise.resolve({ id: "dish-1" }) };

  it("replaces the photo list and keeps the first photo as image", async () => {
    mockPrisma.dish.findUnique.mockResolvedValue({
      ...mockDish,
      cookId: "user-1",
      image: "https://res.cloudinary.com/demo/image/upload/old.jpg",
      images: ["https://res.cloudinary.com/demo/image/upload/old.jpg"],
    });
    const res = await updateDish(
      makeReq("/api/dishes/dish-1", { method: "PUT", body: { title: "Updated", images: PHOTOS }, user: mockUser }),
      params
    );
    expect(res.status).toBe(200);
    expect(mockPrisma.dish.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ images: PHOTOS, image: PHOTOS[0] }) })
    );
  });

  it("removes an optional photo when it is dropped from the list", async () => {
    mockPrisma.dish.findUnique.mockResolvedValue({
      ...mockDish,
      cookId: "user-1",
      image: PHOTOS[0],
      images: PHOTOS,
    });
    const res = await updateDish(
      makeReq("/api/dishes/dish-1", { method: "PUT", body: { title: "Updated", images: [PHOTOS[0]] }, user: mockUser }),
      params
    );
    expect(res.status).toBe(200);
    expect(mockPrisma.dish.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ images: [PHOTOS[0]] }) })
    );
  });

  it("treats a legacy single image as a one-photo list", async () => {
    mockPrisma.dish.findUnique.mockResolvedValue({
      ...mockDish,
      cookId: "user-1",
      image: "https://res.cloudinary.com/demo/image/upload/old.jpg",
      images: [],
    });
    const res = await updateDish(
      makeReq("/api/dishes/dish-1", {
        method: "PUT",
        body: { title: "Updated", image: "https://res.cloudinary.com/demo/image/upload/only.jpg" },
        user: mockUser,
      }),
      params
    );
    expect(res.status).toBe(200);
    expect(mockPrisma.dish.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ images: ["https://res.cloudinary.com/demo/image/upload/only.jpg"], image: "https://res.cloudinary.com/demo/image/upload/only.jpg" }),
      })
    );
  });
});
