export const diagram1 = `
                    B+Tree Index (internal keys guide search; leaves hold row pointers)

                              ┌────────────┐
                              │ 30 ┃ 70    │  Root
                              └─┬────┬───┬─┘
                    ┌───────────┘    │   └───────────┐
                    ▼                ▼               ▼
              ┌───────────┐   ┌───────────┐   ┌───────────┐
              │ 10 ┃ 20   │   │ 40 ┃ 50   │   │ 80 ┃ 90   │  Internal
              └─┬────┬────┘   └─┬────┬────┘   └─┬────┬────┘
                ▼    ▼          ▼    ▼          ▼    ▼
              ┌───┐┌───┐    ┌───┐┌───┐    ┌───┐┌───┐
              │ 1 ││10 │    │31 ││41 │    │71 ││81 │  Leaves (sorted)
              └─┬─┘└─┬─┘    └─┬─┘└─┬─┘    └─┬─┘└─┬─┘
                └──►─┴────────►─┴──────────►─┴──► ... linked list for range scans

  Lookup: traverse internal nodes (O(log N)) → leaf row pointer → fetch row (unless covering index).`;
