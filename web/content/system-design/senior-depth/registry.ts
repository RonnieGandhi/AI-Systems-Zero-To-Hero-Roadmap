import type { SeniorDepth } from "./types";
import { seniorDepth as o_01_url_shortener } from "./overrides/01-url-shortener";
import { seniorDepth as o_02_api_rate_limiter } from "./overrides/02-api-rate-limiter";
import { seniorDepth as o_03_key_value_store } from "./overrides/03-key-value-store";
import { seniorDepth as o_04_unique_id_generator } from "./overrides/04-unique-id-generator";
import { seniorDepth as o_05_notification_system } from "./overrides/05-notification-system";
import { seniorDepth as o_06_news_feed_system } from "./overrides/06-news-feed-system";
import { seniorDepth as o_07_real_time_chat } from "./overrides/07-real-time-chat";
import { seniorDepth as o_08_twitter_timeline } from "./overrides/08-twitter-timeline";
import { seniorDepth as o_101_search_ranking_learning_to_rank } from "./overrides/101-search-ranking-learning-to-rank";
import { seniorDepth as o_103_workflow_orchestration_temporal } from "./overrides/103-workflow-orchestration-temporal";
import { seniorDepth as o_11_typeahead_autocomplete } from "./overrides/11-typeahead-autocomplete";
import { seniorDepth as o_12_search_engine } from "./overrides/12-search-engine";
import { seniorDepth as o_13_web_crawler } from "./overrides/13-web-crawler";
import { seniorDepth as o_15_video_streaming_platform } from "./overrides/15-video-streaming-platform";
import { seniorDepth as o_17_cdn } from "./overrides/17-cdn";
import { seniorDepth as o_19_ride_hailing_uber } from "./overrides/19-ride-hailing-uber";
import { seniorDepth as o_22_ecommerce_platform } from "./overrides/22-ecommerce-platform";
import { seniorDepth as o_23_ticketing_system } from "./overrides/23-ticketing-system";
import { seniorDepth as o_24_payment_gateway } from "./overrides/24-payment-gateway";
import { seniorDepth as o_27_distributed_cache } from "./overrides/27-distributed-cache";
import { seniorDepth as o_28_distributed_job_scheduler } from "./overrides/28-distributed-job-scheduler";
import { seniorDepth as o_30_load_balancer } from "./overrides/30-load-balancer";
import { seniorDepth as o_31_distributed_worker_queue } from "./overrides/31-distributed-worker-queue";
import { seniorDepth as o_32_distributed_message_broker } from "./overrides/32-distributed-message-broker";
import { seniorDepth as o_33_distributed_tracing } from "./overrides/33-distributed-tracing";
import { seniorDepth as o_48_recommendation_system } from "./overrides/48-recommendation-system";
import { seniorDepth as o_52_follower_following_system } from "./overrides/52-follower-following-system";
import { seniorDepth as o_56_foursquare_checkins } from "./overrides/56-foursquare-checkins";
import { seniorDepth as o_84_distributed_consensus_raft_paxos } from "./overrides/84-distributed-consensus-raft-paxos";
import { seniorDepth as d_01_url_shortener } from "./generated/01-url-shortener";
import { seniorDepth as d_02_api_rate_limiter } from "./generated/02-api-rate-limiter";
import { seniorDepth as d_03_key_value_store } from "./generated/03-key-value-store";
import { seniorDepth as d_04_unique_id_generator } from "./generated/04-unique-id-generator";
import { seniorDepth as d_05_notification_system } from "./generated/05-notification-system";
import { seniorDepth as d_06_news_feed_system } from "./generated/06-news-feed-system";
import { seniorDepth as d_07_real_time_chat } from "./generated/07-real-time-chat";
import { seniorDepth as d_08_twitter_timeline } from "./generated/08-twitter-timeline";
import { seniorDepth as d_09_instagram } from "./generated/09-instagram";
import { seniorDepth as d_10_reddit_discussion_forum } from "./generated/10-reddit-discussion-forum";
import { seniorDepth as d_11_typeahead_autocomplete } from "./generated/11-typeahead-autocomplete";
import { seniorDepth as d_12_search_engine } from "./generated/12-search-engine";
import { seniorDepth as d_13_web_crawler } from "./generated/13-web-crawler";
import { seniorDepth as d_14_top_k_rankings } from "./generated/14-top-k-rankings";
import { seniorDepth as d_15_video_streaming_platform } from "./generated/15-video-streaming-platform";
import { seniorDepth as d_16_distributed_stream_processing } from "./generated/16-distributed-stream-processing";
import { seniorDepth as d_17_cdn } from "./generated/17-cdn";
import { seniorDepth as d_18_music_streaming } from "./generated/18-music-streaming";
import { seniorDepth as d_19_ride_hailing_uber } from "./generated/19-ride-hailing-uber";
import { seniorDepth as d_20_proximity_server } from "./generated/20-proximity-server";
import { seniorDepth as d_21_food_delivery } from "./generated/21-food-delivery";
import { seniorDepth as d_22_ecommerce_platform } from "./generated/22-ecommerce-platform";
import { seniorDepth as d_23_ticketing_system } from "./generated/23-ticketing-system";
import { seniorDepth as d_24_payment_gateway } from "./generated/24-payment-gateway";
import { seniorDepth as d_25_dropbox_google_drive } from "./generated/25-dropbox-google-drive";
import { seniorDepth as d_26_pastebin } from "./generated/26-pastebin";
import { seniorDepth as d_27_distributed_cache } from "./generated/27-distributed-cache";
import { seniorDepth as d_28_distributed_job_scheduler } from "./generated/28-distributed-job-scheduler";
import { seniorDepth as d_29_distributed_lock_manager } from "./generated/29-distributed-lock-manager";
import { seniorDepth as d_30_load_balancer } from "./generated/30-load-balancer";
import { seniorDepth as d_31_distributed_worker_queue } from "./generated/31-distributed-worker-queue";
import { seniorDepth as d_32_distributed_message_broker } from "./generated/32-distributed-message-broker";
import { seniorDepth as d_33_distributed_tracing } from "./generated/33-distributed-tracing";
import { seniorDepth as d_34_event_sourcing_system } from "./generated/34-event-sourcing-system";
import { seniorDepth as d_35_live_likes_reactions } from "./generated/35-live-likes-reactions";
import { seniorDepth as d_36_live_comments_system } from "./generated/36-live-comments-system";
import { seniorDepth as d_37_oncall_escalation_system } from "./generated/37-oncall-escalation-system";
import { seniorDepth as d_38_user_analytics_pipeline } from "./generated/38-user-analytics-pipeline";
import { seniorDepth as d_39_distributed_metrics_aggregation } from "./generated/39-distributed-metrics-aggregation";
import { seniorDepth as d_40_realtime_dashboard_metrics } from "./generated/40-realtime-dashboard-metrics";
import { seniorDepth as d_41_log_aggregation_search } from "./generated/41-log-aggregation-search";
import { seniorDepth as d_42_like_count_high_profile } from "./generated/42-like-count-high-profile";
import { seniorDepth as d_43_trending_topics } from "./generated/43-trending-topics";
import { seniorDepth as d_44_top_k_shared_articles } from "./generated/44-top-k-shared-articles";
import { seniorDepth as d_45_tiktok } from "./generated/45-tiktok";
import { seniorDepth as d_46_tinder } from "./generated/46-tinder";
import { seniorDepth as d_47_quora } from "./generated/47-quora";
import { seniorDepth as d_48_recommendation_system } from "./generated/48-recommendation-system";
import { seniorDepth as d_49_ephemeral_stories } from "./generated/49-ephemeral-stories";
import { seniorDepth as d_50_user_presence_system } from "./generated/50-user-presence-system";
import { seniorDepth as d_51_social_graph_store } from "./generated/51-social-graph-store";
import { seniorDepth as d_52_follower_following_system } from "./generated/52-follower-following-system";
import { seniorDepth as d_53_mentions_tagging_system } from "./generated/53-mentions-tagging-system";
import { seniorDepth as d_54_map_rendering_navigation } from "./generated/54-map-rendering-navigation";
import { seniorDepth as d_55_geofencing_service } from "./generated/55-geofencing-service";
import { seniorDepth as d_56_foursquare_checkins } from "./generated/56-foursquare-checkins";
import { seniorDepth as d_57_eta_calculation_service } from "./generated/57-eta-calculation-service";
import { seniorDepth as d_58_realtime_vehicle_tracking } from "./generated/58-realtime-vehicle-tracking";
import { seniorDepth as d_59_bike_sharing_system } from "./generated/59-bike-sharing-system";
import { seniorDepth as d_60_video_transcoding_pipeline } from "./generated/60-video-transcoding-pipeline";
import { seniorDepth as d_61_live_streaming_platform } from "./generated/61-live-streaming-platform";
import { seniorDepth as d_62_image_processing_pipeline } from "./generated/62-image-processing-pipeline";
import { seniorDepth as d_63_thumbnail_generation_service } from "./generated/63-thumbnail-generation-service";
import { seniorDepth as d_64_podcast_delivery_platform } from "./generated/64-podcast-delivery-platform";
import { seniorDepth as d_65_video_recommendation_engine } from "./generated/65-video-recommendation-engine";
import { seniorDepth as d_66_inventory_management_system } from "./generated/66-inventory-management-system";
import { seniorDepth as d_67_shopping_cart_system } from "./generated/67-shopping-cart-system";
import { seniorDepth as d_68_flash_sale_system } from "./generated/68-flash-sale-system";
import { seniorDepth as d_69_order_management_system } from "./generated/69-order-management-system";
import { seniorDepth as d_70_review_rating_system } from "./generated/70-review-rating-system";
import { seniorDepth as d_71_price_comparison_engine } from "./generated/71-price-comparison-engine";
import { seniorDepth as d_72_coupon_discount_engine } from "./generated/72-coupon-discount-engine";
import { seniorDepth as d_73_surge_pricing_system } from "./generated/73-surge-pricing-system";
import { seniorDepth as d_74_digital_wallet_system } from "./generated/74-digital-wallet-system";
import { seniorDepth as d_75_fraud_detection_system } from "./generated/75-fraud-detection-system";
import { seniorDepth as d_76_auth_system_oauth_sso } from "./generated/76-auth-system-oauth-sso";
import { seniorDepth as d_77_stock_exchange_matching_engine } from "./generated/77-stock-exchange-matching-engine";
import { seniorDepth as d_78_banking_ledger_system } from "./generated/78-banking-ledger-system";
import { seniorDepth as d_79_multi_currency_payment } from "./generated/79-multi-currency-payment";
import { seniorDepth as d_80_ab_testing_platform } from "./generated/80-ab-testing-platform";
import { seniorDepth as d_81_content_moderation_system } from "./generated/81-content-moderation-system";
import { seniorDepth as d_82_google_docs_collaborative_editing } from "./generated/82-google-docs-collaborative-editing";
import { seniorDepth as d_83_video_conferencing_zoom } from "./generated/83-video-conferencing-zoom";
import { seniorDepth as d_84_distributed_consensus_raft_paxos } from "./generated/84-distributed-consensus-raft-paxos";
import { seniorDepth as d_85_circuit_breaker } from "./generated/85-circuit-breaker";
import { seniorDepth as d_86_time_series_database } from "./generated/86-time-series-database";
import { seniorDepth as d_87_blob_storage_s3 } from "./generated/87-blob-storage-s3";
import { seniorDepth as d_88_service_discovery } from "./generated/88-service-discovery";
import { seniorDepth as d_89_feature_flag_system } from "./generated/89-feature-flag-system";
import { seniorDepth as d_90_realtime_bidding_system } from "./generated/90-realtime-bidding-system";
import { seniorDepth as d_91_multiplayer_game_backend } from "./generated/91-multiplayer-game-backend";
import { seniorDepth as d_92_p2p_file_transfer_bittorrent } from "./generated/92-p2p-file-transfer-bittorrent";
import { seniorDepth as d_93_email_service_gmail } from "./generated/93-email-service-gmail";
import { seniorDepth as d_94_cryptocurrency_exchange } from "./generated/94-cryptocurrency-exchange";
import { seniorDepth as d_95_leaderboard_system } from "./generated/95-leaderboard-system";
import { seniorDepth as d_96_hotel_booking_system } from "./generated/96-hotel-booking-system";
import { seniorDepth as d_97_backup_disaster_recovery } from "./generated/97-backup-disaster-recovery";
import { seniorDepth as d_98_ad_click_prediction } from "./generated/98-ad-click-prediction";
import { seniorDepth as d_99_ml_feature_store } from "./generated/99-ml-feature-store";
import { seniorDepth as d_100_shared_calendar_system } from "./generated/100-shared-calendar-system";
import { seniorDepth as d_101_search_ranking_learning_to_rank } from "./generated/101-search-ranking-learning-to-rank";
import { seniorDepth as d_102_cdc_pipeline } from "./generated/102-cdc-pipeline";
import { seniorDepth as d_103_workflow_orchestration_temporal } from "./generated/103-workflow-orchestration-temporal";

import { seniorDepth as d_104_online_judge_leetcode } from "./generated/104-online-judge-leetcode";
import { seniorDepth as d_105_relational_database_postgresql } from "./generated/105-relational-database-postgresql";
import { seniorDepth as d_106_distributed_coordination_zookeeper } from "./generated/106-distributed-coordination-zookeeper";
import { seniorDepth as d_107_code_hosting_platform_github } from "./generated/107-code-hosting-platform-github";
import { seniorDepth as d_108_llm_chat_application_chatgpt } from "./generated/108-llm-chat-application-chatgpt";
import { seniorDepth as d_109_autonomous_coding_agent_devin } from "./generated/109-autonomous-coding-agent-devin";
import { seniorDepth as d_110_api_gateway_kong } from "./generated/110-api-gateway-kong";
import { seniorDepth as d_111_document_qa_platform_rag } from "./generated/111-document-qa-platform-rag";
const SENIOR_DEPTH: Record<string, SeniorDepth> = {
  "01-url-shortener": d_01_url_shortener,
  "02-api-rate-limiter": d_02_api_rate_limiter,
  "03-key-value-store": d_03_key_value_store,
  "04-unique-id-generator": d_04_unique_id_generator,
  "05-notification-system": d_05_notification_system,
  "06-news-feed-system": d_06_news_feed_system,
  "07-real-time-chat": d_07_real_time_chat,
  "08-twitter-timeline": d_08_twitter_timeline,
  "09-instagram": d_09_instagram,
  "10-reddit-discussion-forum": d_10_reddit_discussion_forum,
  "11-typeahead-autocomplete": d_11_typeahead_autocomplete,
  "12-search-engine": d_12_search_engine,
  "13-web-crawler": d_13_web_crawler,
  "14-top-k-rankings": d_14_top_k_rankings,
  "15-video-streaming-platform": d_15_video_streaming_platform,
  "16-distributed-stream-processing": d_16_distributed_stream_processing,
  "17-cdn": d_17_cdn,
  "18-music-streaming": d_18_music_streaming,
  "19-ride-hailing-uber": d_19_ride_hailing_uber,
  "20-proximity-server": d_20_proximity_server,
  "21-food-delivery": d_21_food_delivery,
  "22-ecommerce-platform": d_22_ecommerce_platform,
  "23-ticketing-system": d_23_ticketing_system,
  "24-payment-gateway": d_24_payment_gateway,
  "25-dropbox-google-drive": d_25_dropbox_google_drive,
  "26-pastebin": d_26_pastebin,
  "27-distributed-cache": d_27_distributed_cache,
  "28-distributed-job-scheduler": d_28_distributed_job_scheduler,
  "29-distributed-lock-manager": d_29_distributed_lock_manager,
  "30-load-balancer": d_30_load_balancer,
  "31-distributed-worker-queue": d_31_distributed_worker_queue,
  "32-distributed-message-broker": d_32_distributed_message_broker,
  "33-distributed-tracing": d_33_distributed_tracing,
  "34-event-sourcing-system": d_34_event_sourcing_system,
  "35-live-likes-reactions": d_35_live_likes_reactions,
  "36-live-comments-system": d_36_live_comments_system,
  "37-oncall-escalation-system": d_37_oncall_escalation_system,
  "38-user-analytics-pipeline": d_38_user_analytics_pipeline,
  "39-distributed-metrics-aggregation": d_39_distributed_metrics_aggregation,
  "40-realtime-dashboard-metrics": d_40_realtime_dashboard_metrics,
  "41-log-aggregation-search": d_41_log_aggregation_search,
  "42-like-count-high-profile": d_42_like_count_high_profile,
  "43-trending-topics": d_43_trending_topics,
  "44-top-k-shared-articles": d_44_top_k_shared_articles,
  "45-tiktok": d_45_tiktok,
  "46-tinder": d_46_tinder,
  "47-quora": d_47_quora,
  "48-recommendation-system": d_48_recommendation_system,
  "49-ephemeral-stories": d_49_ephemeral_stories,
  "50-user-presence-system": d_50_user_presence_system,
  "51-social-graph-store": d_51_social_graph_store,
  "52-follower-following-system": d_52_follower_following_system,
  "53-mentions-tagging-system": d_53_mentions_tagging_system,
  "54-map-rendering-navigation": d_54_map_rendering_navigation,
  "55-geofencing-service": d_55_geofencing_service,
  "56-foursquare-checkins": d_56_foursquare_checkins,
  "57-eta-calculation-service": d_57_eta_calculation_service,
  "58-realtime-vehicle-tracking": d_58_realtime_vehicle_tracking,
  "59-bike-sharing-system": d_59_bike_sharing_system,
  "60-video-transcoding-pipeline": d_60_video_transcoding_pipeline,
  "61-live-streaming-platform": d_61_live_streaming_platform,
  "62-image-processing-pipeline": d_62_image_processing_pipeline,
  "63-thumbnail-generation-service": d_63_thumbnail_generation_service,
  "64-podcast-delivery-platform": d_64_podcast_delivery_platform,
  "65-video-recommendation-engine": d_65_video_recommendation_engine,
  "66-inventory-management-system": d_66_inventory_management_system,
  "67-shopping-cart-system": d_67_shopping_cart_system,
  "68-flash-sale-system": d_68_flash_sale_system,
  "69-order-management-system": d_69_order_management_system,
  "70-review-rating-system": d_70_review_rating_system,
  "71-price-comparison-engine": d_71_price_comparison_engine,
  "72-coupon-discount-engine": d_72_coupon_discount_engine,
  "73-surge-pricing-system": d_73_surge_pricing_system,
  "74-digital-wallet-system": d_74_digital_wallet_system,
  "75-fraud-detection-system": d_75_fraud_detection_system,
  "76-auth-system-oauth-sso": d_76_auth_system_oauth_sso,
  "77-stock-exchange-matching-engine": d_77_stock_exchange_matching_engine,
  "78-banking-ledger-system": d_78_banking_ledger_system,
  "79-multi-currency-payment": d_79_multi_currency_payment,
  "80-ab-testing-platform": d_80_ab_testing_platform,
  "81-content-moderation-system": d_81_content_moderation_system,
  "82-google-docs-collaborative-editing": d_82_google_docs_collaborative_editing,
  "83-video-conferencing-zoom": d_83_video_conferencing_zoom,
  "84-distributed-consensus-raft-paxos": d_84_distributed_consensus_raft_paxos,
  "85-circuit-breaker": d_85_circuit_breaker,
  "86-time-series-database": d_86_time_series_database,
  "87-blob-storage-s3": d_87_blob_storage_s3,
  "88-service-discovery": d_88_service_discovery,
  "89-feature-flag-system": d_89_feature_flag_system,
  "90-realtime-bidding-system": d_90_realtime_bidding_system,
  "91-multiplayer-game-backend": d_91_multiplayer_game_backend,
  "92-p2p-file-transfer-bittorrent": d_92_p2p_file_transfer_bittorrent,
  "93-email-service-gmail": d_93_email_service_gmail,
  "94-cryptocurrency-exchange": d_94_cryptocurrency_exchange,
  "95-leaderboard-system": d_95_leaderboard_system,
  "96-hotel-booking-system": d_96_hotel_booking_system,
  "97-backup-disaster-recovery": d_97_backup_disaster_recovery,
  "98-ad-click-prediction": d_98_ad_click_prediction,
  "99-ml-feature-store": d_99_ml_feature_store,
  "100-shared-calendar-system": d_100_shared_calendar_system,
  "101-search-ranking-learning-to-rank": d_101_search_ranking_learning_to_rank,
  "102-cdc-pipeline": d_102_cdc_pipeline,
  "103-workflow-orchestration-temporal": d_103_workflow_orchestration_temporal,
  "104-online-judge-leetcode": d_104_online_judge_leetcode,
  "105-relational-database-postgresql": d_105_relational_database_postgresql,
  "106-distributed-coordination-zookeeper": d_106_distributed_coordination_zookeeper,
  "107-code-hosting-platform-github": d_107_code_hosting_platform_github,
  "108-llm-chat-application-chatgpt": d_108_llm_chat_application_chatgpt,
  "109-autonomous-coding-agent-devin": d_109_autonomous_coding_agent_devin,
  "110-api-gateway-kong": d_110_api_gateway_kong,
  "111-document-qa-platform-rag": d_111_document_qa_platform_rag,
};

/** Hand-crafted senior/staff depth overrides (take precedence over generated) */
const OVERRIDES: Record<string, SeniorDepth> = {
  "01-url-shortener": o_01_url_shortener,
  "02-api-rate-limiter": o_02_api_rate_limiter,
  "03-key-value-store": o_03_key_value_store,
  "04-unique-id-generator": o_04_unique_id_generator,
  "05-notification-system": o_05_notification_system,
  "06-news-feed-system": o_06_news_feed_system,
  "07-real-time-chat": o_07_real_time_chat,
  "08-twitter-timeline": o_08_twitter_timeline,
  "101-search-ranking-learning-to-rank": o_101_search_ranking_learning_to_rank,
  "103-workflow-orchestration-temporal": o_103_workflow_orchestration_temporal,
  "11-typeahead-autocomplete": o_11_typeahead_autocomplete,
  "12-search-engine": o_12_search_engine,
  "13-web-crawler": o_13_web_crawler,
  "15-video-streaming-platform": o_15_video_streaming_platform,
  "17-cdn": o_17_cdn,
  "19-ride-hailing-uber": o_19_ride_hailing_uber,
  "22-ecommerce-platform": o_22_ecommerce_platform,
  "23-ticketing-system": o_23_ticketing_system,
  "24-payment-gateway": o_24_payment_gateway,
  "27-distributed-cache": o_27_distributed_cache,
  "28-distributed-job-scheduler": o_28_distributed_job_scheduler,
  "30-load-balancer": o_30_load_balancer,
  "31-distributed-worker-queue": o_31_distributed_worker_queue,
  "32-distributed-message-broker": o_32_distributed_message_broker,
  "33-distributed-tracing": o_33_distributed_tracing,
  "48-recommendation-system": o_48_recommendation_system,
  "52-follower-following-system": o_52_follower_following_system,
  "56-foursquare-checkins": o_56_foursquare_checkins,
  "84-distributed-consensus-raft-paxos": o_84_distributed_consensus_raft_paxos,
};

const MERGED: Record<string, SeniorDepth> = { ...SENIOR_DEPTH, ...OVERRIDES };

export function getSeniorDepth(slug: string): SeniorDepth | undefined {
  return MERGED[slug];
}

export function getAllSeniorDepthSlugs(): string[] {
  return Object.keys(MERGED);
}
