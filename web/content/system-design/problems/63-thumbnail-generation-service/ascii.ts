export const architectureAscii = `
┌──────────────┐     ┌──────────────┐
│  Video       │     │  Image       │
│  Upload      │     │  Upload      │
│  Service     │     │  Service     │
└──────┬───────┘     └──────┬───────┘
       │                    │
       └─────────┬──────────┘
                 │
          ┌──────▼───────┐
          │    Kafka     │
          │ (thumbnail   │
          │  requests)   │
          └──────┬───────┘
                 │
    ┌────────────┼────────────┐
    │            │            │
┌───▼────┐    ┌──▼─────┐  ┌───▼────┐
│ Video  │    │ Image  │  │ Doc    │
│ Thumb  │    │ Thumb  │  │ Thumb  │
│ Worker │    │ Worker │  │ Worker │
│        │    │        │  │ (PDF,  │
│ FFmpeg │    │ libvips│  │ PPTX)  │
│ + ML   │    │        │  │        │
└───┬────┘    └──┬─────┘  └───┬────┘
    │            │            │
    └────────────┼────────────┘
                 │
          ┌──────▼───────┐
          │   S3         │
          │  /thumbnails │
          └──────┬───────┘
                 │
          ┌──────▼───────┐    ┌──────────────┐
          │  Metadata    │    │     CDN      │
          │  DB (MySQL)  │    │  (serve      │
          │  + Redis     │    │   thumbnails │
          │              │    │   at edge)   │
          └──────────────┘    └──────────────┘
`;
