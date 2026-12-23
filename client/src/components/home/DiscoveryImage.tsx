import { discoveryFallbackSrc, discoverySrcSet, type DiscoveryImage as DiscoveryImageType } from "./images";

export default function DiscoveryImage({
  image,
  sizes,
  className = "",
  priority = false,
}: {
  image: DiscoveryImageType;
  sizes: string;
  className?: string;
  priority?: boolean;
}) {
  return (
    <img
      src={discoveryFallbackSrc(image)}
      srcSet={discoverySrcSet(image)}
      sizes={sizes}
      width={image.width}
      height={image.height}
      alt={image.alt}
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : "auto"}
      decoding="async"
      className={className}
    />
  );
}
