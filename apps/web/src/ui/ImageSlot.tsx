// M20 (user, 27/11/2026): a picture in a lesson. Until the image file exists it shows a placeholder
// of the same size with the caption, so lessons can be written and tested before the pictures are
// made. Images live in data/lessons/images/ (20.4 lists the slots that are still empty).
export interface ImageSlotProps {
  /** The image's URL once it exists; empty = placeholder. */
  src?: string;
  /** What the picture shows, for screen readers. */
  alt: string;
  caption?: string;
  /** Width ÷ height, so the placeholder takes the picture's space. */
  aspect?: number;
}

export function ImageSlot({ src, alt, caption, aspect = 16 / 9 }: ImageSlotProps) {
  return (
    <figure className="image-slot">
      {src ? (
        <img src={src} alt={alt} style={{ aspectRatio: String(aspect) }} />
      ) : (
        <div className="image-slot-empty" style={{ aspectRatio: String(aspect) }} role="img" aria-label={`${alt} (image coming)`}>
          <span>Image coming</span>
        </div>
      )}
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  );
}
