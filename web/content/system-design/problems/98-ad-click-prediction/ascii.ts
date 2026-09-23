export const architectureAscii = `
┌──────────────────────────────────────────────────────────────────┐
│  REAL-TIME SERVING (< 10ms per prediction)                       │
│                                                                  │
│  Ad Request → Feature Retrieval (Redis, < 2ms)                   │
│             → Feature Assembly (user + ad + context features)    │
│             → Model Inference (ONNX/TensorRT, < 5ms)             │
│             → Return P(click) score                              │
│                                                                  │
│  Model: Gradient Boosted Trees (LightGBM) or Deep & Cross Network│
│  Features (~100):                                                │
│    User: age, gender, interests, past CTR, session depth         │
│    Ad: category, advertiser, creative size, historical CTR       │
│    Context: page category, time of day, device, geo              │
│    Cross: user_interest x ad_category (interaction features)     │
└──────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────┐
│  FEATURE STORE                                                   │
│                                                                  │
│  Offline (Batch):                                                │
│  - Spark/Hive: compute user-level features daily                 │
│  - Historical CTR per user-ad_category, click patterns           │
│  - Write to Redis / DynamoDB                                     │
│                                                                  │
│  Online (Real-time):                                             │
│  - Flink: streaming features (session clicks, recency)           │
│  - Write to Redis (TTL: 1 hour)                                  │
│                                                                  │
│  Training ↔ Serving consistency:                                 │
│  - Same feature pipeline code for training and serving           │
│  - Feature store ensures no training-serving skew                │
└──────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────┐
│  TRAINING PIPELINE (Daily)                                       │
│                                                                  │
│  1. Click logs (Kafka → S3) → training data                      │
│  2. Label: clicked=1, not_clicked=0 (with attribution window)    │
│  3. Feature engineering (Spark): join click logs with features   │
│  4. Train model (LightGBM / DNN)                                 │
│  5. Calibration: isotonic regression to match predicted vs actual│
│  6. Evaluation: AUC, LogLoss, calibration plot                   │
│  7. A/B deploy: shadow mode → 1% canary → 50% → 100%             │
│                                                                  │
│  Challenge: Class imbalance (CTR ~1%, 99% negative)              │
│  Solution: Negative downsampling + weight correction             │
│                                                                  │
│  Kafka topics: ad-impressions, click-events, prediction-logs     │
└──────────────────────────────────────────────────────────────────┘
`;
