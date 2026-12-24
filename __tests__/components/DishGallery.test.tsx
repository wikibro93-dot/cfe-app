import { render, screen, fireEvent } from "@testing-library/react";
import { DishGallery } from "@/components/dishes/DishGallery"; jest.mock("next/image", () => ({ __esModule: true, default: (props: any) => <img {...props} src={typeof props.src === "string" ? props.src : props.src?.src ?? ""} /> }));

const PHOTOS = [
  "https://example.com/1.jpg",
  "https://example.com/2.jpg",
  "https://example.com/3.jpg",
];

describe("DishGallery", () => {
  it("shows the first photo large and the rest as thumbnails", () => {
    render(<DishGallery dish={{ image: PHOTOS[0], images: PHOTOS }} title="Biryani" />);
    expect(screen.getByAltText("Biryani photo 1 of 3")).toBeInTheDocument();
    expect(screen.getByLabelText("View photo 2")).toBeInTheDocument();
    expect(screen.getByLabelText("View photo 3")).toBeInTheDocument();
    expect(screen.getAllByAltText(/Biryani photo/)).toHaveLength(4);
  });

  it("switches the main photo when a thumbnail is clicked", () => {
    render(<DishGallery dish={{ image: PHOTOS[0], images: PHOTOS }} title="Biryani" />);
    fireEvent.click(screen.getByLabelText("View photo 3"));
    expect(screen.getByAltText("Biryani photo 3 of 3")).toBeInTheDocument();
  });

  it("shows a single legacy photo with no thumbnails", () => {
    render(<DishGallery dish={{ image: PHOTOS[0] }} title="Biryani" />);
    expect(screen.getByAltText("Biryani photo 1 of 1")).toBeInTheDocument();
    expect(screen.queryByLabelText("View photo 2")).not.toBeInTheDocument();
  });

  it("renders nothing when there is no photo", () => {
    const { container } = render(<DishGallery dish={{ image: null, images: [] }} title="Biryani" />);
    expect(container.firstChild).toBeNull();
  });
});
