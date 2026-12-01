import * as concept_01_back_of_the_envelope_estimation from "./01-back-of-the-envelope-estimation";
import * as concept_02_client_server_vs_peer_to_peer from "./02-client-server-vs-peer-to-peer";
import * as concept_03_network_protocols_http_grpc_websocket_dns from "./03-network-protocols-http-grpc-websocket-dns";
import * as concept_04_scaling_0_to_1m_users from "./04-scaling-0-to-1m-users";
import * as concept_05_consistent_hashing from "./05-consistent-hashing";
import * as concept_06_sql_vs_nosql from "./06-sql-vs-nosql";
import * as concept_07_cap_theorem_and_consistency_models from "./07-cap-theorem-and-consistency-models";
import * as concept_08_replication_failover_and_leader_election from "./08-replication-failover-and-leader-election";
import * as concept_09_sharding_and_partitioning from "./09-sharding-and-partitioning";
import * as concept_10_indexing_and_query_optimization from "./10-indexing-and-query-optimization";
import * as concept_11_distributed_transactions_2pc_vs_saga from "./11-distributed-transactions-2pc-vs-saga";
import * as concept_12_caching_patterns_and_invalidation from "./12-caching-patterns-and-invalidation";
import * as concept_13_redis_patterns_for_interview_systems from "./13-redis-patterns-for-interview-systems";
import * as concept_14_load_balancing_algorithms from "./14-load-balancing-algorithms";
import * as concept_15_proxy_and_reverse_proxy_patterns from "./15-proxy-and-reverse-proxy-patterns";
import * as concept_16_cdn_and_edge_delivery from "./16-cdn-and-edge-delivery";
import * as concept_17_message_queues_fundamentals from "./17-message-queues-fundamentals";
import * as concept_18_kafka_architecture_and_guarantees from "./18-kafka-architecture-and-guarantees";
import * as concept_19_event_sourcing_and_cqrs from "./19-event-sourcing-and-cqrs";
import * as concept_20_stream_processing_basics from "./20-stream-processing-basics";
import * as concept_21_storage_types_block_file_object from "./21-storage-types-block-file-object";
import * as concept_22_raid_and_durability_basics from "./22-raid-and-durability-basics";
import * as concept_23_wal_and_data_durability from "./23-wal-and-data-durability";
import * as concept_24_distributed_file_systems_gfs_hdfs from "./24-distributed-file-systems-gfs-hdfs";
import * as concept_25_circuit_breaker_retries_and_bulkheads from "./25-circuit-breaker-retries-and-bulkheads";
import * as concept_26_bloom_filter from "./26-bloom-filter";
import * as concept_27_merkle_tree from "./27-merkle-tree";
import * as concept_28_gossip_protocol from "./28-gossip-protocol";
import * as concept_29_observability_and_distributed_tracing from "./29-observability-and-distributed-tracing";
import * as concept_30_microservices_patterns_strangler_saga_outbox from "./30-microservices-patterns-strangler-saga-outbox";
import * as concept_31_system_design_interview_patterns from "./31-system-design-interview-patterns";
import * as concept_32_api_contract_and_integration_design from "./32-api-contract-and-integration-design";
import * as concept_33_time_series_and_metrics_storage from "./33-time-series-and-metrics-storage";
import * as concept_34_idempotency_and_exactly_once_effects from "./34-idempotency-and-exactly-once-effects";
import * as concept_35_vector_embeddings_and_ann_search from "./35-vector-embeddings-and-ann-search";
import * as concept_36_data_serialization_and_schema_evolution from "./36-data-serialization-and-schema-evolution";
import * as concept_37_backpressure_and_load_shedding from "./37-backpressure-and-load-shedding";
import * as concept_38_multi_region_and_disaster_recovery from "./38-multi-region-and-disaster-recovery";
import * as concept_39_real_time_delivery_websocket_sse_and_polling from "./39-real-time-delivery-websocket-sse-and-polling";
import * as concept_40_search_and_inverted_index_fundamentals from "./40-search-and-inverted-index-fundamentals";
import * as concept_41_geospatial_indexing_geohash_quadtree_and_s2 from "./41-geospatial-indexing-geohash-quadtree-and-s2";
import * as concept_42_transaction_isolation_and_mvcc from "./42-transaction-isolation-and-mvcc";

import type { ConceptContent } from "@/content/content-types";

const registry = new Map<string, { title: string, summary: string, content: string | ConceptContent }>();

registry.set("01-back-of-the-envelope-estimation", concept_01_back_of_the_envelope_estimation);
registry.set("02-client-server-vs-peer-to-peer", concept_02_client_server_vs_peer_to_peer);
registry.set("03-network-protocols-http-grpc-websocket-dns", concept_03_network_protocols_http_grpc_websocket_dns);
registry.set("04-scaling-0-to-1m-users", concept_04_scaling_0_to_1m_users);
registry.set("05-consistent-hashing", concept_05_consistent_hashing);
registry.set("06-sql-vs-nosql", concept_06_sql_vs_nosql);
registry.set("07-cap-theorem-and-consistency-models", concept_07_cap_theorem_and_consistency_models);
registry.set("08-replication-failover-and-leader-election", concept_08_replication_failover_and_leader_election);
registry.set("09-sharding-and-partitioning", concept_09_sharding_and_partitioning);
registry.set("10-indexing-and-query-optimization", concept_10_indexing_and_query_optimization);
registry.set("11-distributed-transactions-2pc-vs-saga", concept_11_distributed_transactions_2pc_vs_saga);
registry.set("12-caching-patterns-and-invalidation", concept_12_caching_patterns_and_invalidation);
registry.set("13-redis-patterns-for-interview-systems", concept_13_redis_patterns_for_interview_systems);
registry.set("14-load-balancing-algorithms", concept_14_load_balancing_algorithms);
registry.set("15-proxy-and-reverse-proxy-patterns", concept_15_proxy_and_reverse_proxy_patterns);
registry.set("16-cdn-and-edge-delivery", concept_16_cdn_and_edge_delivery);
registry.set("17-message-queues-fundamentals", concept_17_message_queues_fundamentals);
registry.set("18-kafka-architecture-and-guarantees", concept_18_kafka_architecture_and_guarantees);
registry.set("19-event-sourcing-and-cqrs", concept_19_event_sourcing_and_cqrs);
registry.set("20-stream-processing-basics", concept_20_stream_processing_basics);
registry.set("21-storage-types-block-file-object", concept_21_storage_types_block_file_object);
registry.set("22-raid-and-durability-basics", concept_22_raid_and_durability_basics);
registry.set("23-wal-and-data-durability", concept_23_wal_and_data_durability);
registry.set("24-distributed-file-systems-gfs-hdfs", concept_24_distributed_file_systems_gfs_hdfs);
registry.set("25-circuit-breaker-retries-and-bulkheads", concept_25_circuit_breaker_retries_and_bulkheads);
registry.set("26-bloom-filter", concept_26_bloom_filter);
registry.set("27-merkle-tree", concept_27_merkle_tree);
registry.set("28-gossip-protocol", concept_28_gossip_protocol);
registry.set("29-observability-and-distributed-tracing", concept_29_observability_and_distributed_tracing);
registry.set("30-microservices-patterns-strangler-saga-outbox", concept_30_microservices_patterns_strangler_saga_outbox);
registry.set("31-system-design-interview-patterns", concept_31_system_design_interview_patterns);
registry.set("32-api-contract-and-integration-design", concept_32_api_contract_and_integration_design);
registry.set("33-time-series-and-metrics-storage", concept_33_time_series_and_metrics_storage);
registry.set("34-idempotency-and-exactly-once-effects", concept_34_idempotency_and_exactly_once_effects);
registry.set("35-vector-embeddings-and-ann-search", concept_35_vector_embeddings_and_ann_search);
registry.set("36-data-serialization-and-schema-evolution", concept_36_data_serialization_and_schema_evolution);
registry.set("37-backpressure-and-load-shedding", concept_37_backpressure_and_load_shedding);
registry.set("38-multi-region-and-disaster-recovery", concept_38_multi_region_and_disaster_recovery);
registry.set("39-real-time-delivery-websocket-sse-and-polling", concept_39_real_time_delivery_websocket_sse_and_polling);
registry.set("40-search-and-inverted-index-fundamentals", concept_40_search_and_inverted_index_fundamentals);
registry.set("41-geospatial-indexing-geohash-quadtree-and-s2", concept_41_geospatial_indexing_geohash_quadtree_and_s2);
registry.set("42-transaction-isolation-and-mvcc", concept_42_transaction_isolation_and_mvcc);

export function getConcept(slug: string) {
  return registry.get(slug);
}

export function getAllConcepts() {
  return Array.from(registry.entries()).map(([slug, data]) => ({ slug, ...data }));
}
