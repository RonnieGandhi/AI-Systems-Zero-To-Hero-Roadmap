export const architectureAscii = `
┌────────────────────────────────────────────────────────────────────┘
│                        Content Creation Flow                        |
│                                                                      |
│  User types: "Great photo with @alice and @bob! #sunset"            |
│                                                                      |
│  Client-side:                                                        |
│  1. Detect "@" character -> trigger autocomplete                    |
│  2. Show dropdown: alice_smith, alice_wonder, alice_in_chains       |
│  3. User selects "alice_smith" -> store mention metadata            |
│  4. On post submit: send content + mention list to server           |
└────────────────────────────┬───────────────────────────────────────┘
                             │
                      ┌──────v──────┐
                      │   Post /    │
                      │   Comment   │
                      │   Service   │
                      └──────┬──────┘
                             │
         ┌───────────────────┼───────────────────┐
         │                   │                   │
  ┌──────v──────┐    ┌───────v───────┐   ┌───────v───────┐
  │  Content    │    │  Mention      │   │ Autocomplete  │
  │  Store      │    │  Service      │   │ Service       │
  │             │    │               │   │               │
  │  MySQL:     │    │  1. Validate  │   │ Trie / ES     │
  │  posts,     │    │     mentioned │   │ index for     │
  |  comments   |    |     users     |   | username      |
  |  with       |    |     exist     |   | prefix search |
  |  rendered   |    |  2. Check     |   |               |
  |  mention    |    |     permissions|  |               |
  │  links      │    │  3. Store     │   │               │
  │             │    │     mention   │   │               │
  │             │    │     records   │   │               │
  │             │    │  4. Kafka     │   │               │
  │             │    │     event     │   │               │
  └─────────────┘    └───────┬───────┘   └───────────────┘
                             │
                      ┌──────v──────┐
                      │    Kafka    │
                      │ (mentions   │
                      │  topic)     │
                      └──────┬──────┘
                             │
              ┌──────────────┼──────────────┐
              │              │              │
       ┌──────v──────┐ ┌────v──────┐ ┌─────v──────┐
       │ Notification│ │ Mention   │ │ Analytics  │
       │ Service     │ │ Feed      │ │ (mention   │
       │             │ │ Builder   │ │  tracking) │
       │ Push/email  │ │           │ │            │
       │ to mentioned│ │ Build     │ │            │
       │ users       │ │ "tagged   │ │            │
       │             │ │ in" feed  │ │            │
       └─────────────┘ └───────────┘ └────────────┘
`;
