import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Thumbnail Service";
export const summary = "Design a thumbnail generation service that accepts image upload events, generates multiple resolution variants asynchronously, stores results, and notifies callers on completion.";
export const category = "Media";
export const difficulty = 3;
export const keyFocus = "Async Job Processing";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

enum JobStatus {
    PENDING, PROCESSING, DONE, FAILED
}

class Resolution {
    private final int width;
    private final int height;

    public Resolution(int width, int height) {
        this.width = width;
        this.height = height;
    }

    public int getWidth() { return width; }
    public int getHeight() { return height; }

    @Override
    public String toString() {
        return width + "x" + height;
    }
}

class ThumbnailJob {
    private final String id;
    private final String originalImageId;
    private final List<Resolution> resolutions;
    private JobStatus status;
    private int retries;
    private final int maxRetries;
    private final Map<String, String> generatedPaths; // resolution -> storagePath
    private String errorMessage;
    private final long createdAtMs;

    public ThumbnailJob(String id, String originalImageId, List<Resolution> resolutions, int maxRetries) {
        this.id = id;
        this.originalImageId = originalImageId;
        this.resolutions = new ArrayList<>(resolutions);
        this.status = JobStatus.PENDING;
        this.retries = 0;
        this.maxRetries = maxRetries;
        this.generatedPaths = new ConcurrentHashMap<>();
        this.createdAtMs = System.currentTimeMillis();
    }

    public String getId() { return id; }
    public String getOriginalImageId() { return originalImageId; }
    public List<Resolution> getResolutions() { return resolutions; }
    public synchronized JobStatus getStatus() { return status; }
    public synchronized void setStatus(JobStatus status) { this.status = status; }
    // Atomic compare-and-set: exactly one caller can move the job from expected to next
    public synchronized boolean compareAndSetStatus(JobStatus expected, JobStatus next) {
        if (status != expected) return false;
        status = next;
        return true;
    }
    public synchronized int getRetries() { return retries; }
    public synchronized void incrementRetries() { this.retries++; }
    public synchronized void resetRetries() { this.retries = 0; }
    public int getMaxRetries() { return maxRetries; }
    public Map<String, String> getGeneratedPaths() { return generatedPaths; }
    public synchronized String getErrorMessage() { return errorMessage; }
    public synchronized void setErrorMessage(String msg) { this.errorMessage = msg; }
}

interface ImageProcessor {
    String process(String imageId, Resolution resolution) throws Exception;
}

class HighQualityImageProcessor implements ImageProcessor {
    @Override
    public String process(String imageId, Resolution res) throws Exception {
        // Simulating unstable imaging network
        if (Math.random() < 0.15) {
            throw new RuntimeException("Transcoder failed to load image buffers.");
        }
        return "/storage/thumbnails/hq_" + imageId + "_" + res.getWidth() + "x" + res.getHeight() + ".jpg";
    }
}

class FastImageProcessor implements ImageProcessor {
    @Override
    public String process(String imageId, Resolution res) throws Exception {
        return "/storage/thumbnails/fast_" + imageId + "_" + res.getWidth() + "x" + res.getHeight() + ".jpg";
    }
}

class ThumbnailService {
    private final ConcurrentHashMap<String, ThumbnailJob> jobs = new ConcurrentHashMap<>();
    private final BlockingQueue<String> jobQueue = new LinkedBlockingQueue<>();
    private final ConcurrentHashMap<String, List<String>> callbacks = new ConcurrentHashMap<>();
    private final ExecutorService workerPool;
    private final ScheduledExecutorService retryScheduler = Executors.newScheduledThreadPool(1);
    private final int defaultMaxRetries = 3;
    private final ImageProcessor imageProcessor;

    public ThumbnailService(int threadCount, ImageProcessor processor) {
        this.imageProcessor = Objects.requireNonNull(processor);
        this.workerPool = Executors.newFixedThreadPool(threadCount);
        for (int i = 0; i < threadCount; i++) {
            workerPool.submit(this::processQueue);
        }
    }

    // Submit Job with Idempotency Validation
    public String submitJob(String imageId, List<Resolution> resolutions, String callbackUrl) {
        String jobId = calculateIdempotencyKey(imageId, resolutions);

        // Register callback url if provided
        if (callbackUrl != null) {
            callbacks.computeIfAbsent(jobId, k -> new CopyOnWriteArrayList<>()).add(callbackUrl);
        }

        // Idempotency Check: putIfAbsent is atomic, so concurrent callers create only one job
        ThumbnailJob newJob = new ThumbnailJob(jobId, imageId, resolutions, defaultMaxRetries);
        ThumbnailJob existing = jobs.putIfAbsent(jobId, newJob);
        if (existing != null) {
            resubmitFailed(jobId);
            return jobId;
        }

        jobQueue.offer(jobId);

        return jobId;
    }

    // Only the one caller that wins the FAILED to PENDING compare-and-set enqueues the job
    public boolean resubmitFailed(String jobId) {
        ThumbnailJob job = jobs.get(jobId);
        if (job == null || !job.compareAndSetStatus(JobStatus.FAILED, JobStatus.PENDING)) {
            return false;
        }
        job.setErrorMessage(null);
        job.resetRetries(); // a resubmitted job earns its full retry budget again
        jobQueue.offer(jobId);
        return true;
    }

    public ThumbnailJob getJobStatus(String jobId) {
        return jobs.get(jobId);
    }

    private void processQueue() {
        try {
            while (!Thread.currentThread().isInterrupted()) {
                String jobId = jobQueue.take(); // Blocks until job is ready
                ThumbnailJob job = jobs.get(jobId);
                if (job == null) continue;

                processJob(job);
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private void processJob(ThumbnailJob job) {
        job.setStatus(JobStatus.PROCESSING);

        try {
            for (Resolution res : job.getResolutions()) {
                String resultPath = imageProcessor.process(job.getOriginalImageId(), res);
                job.getGeneratedPaths().put(res.toString(), resultPath);
            }
            job.setStatus(JobStatus.DONE);
        } catch (Exception e) {
            job.incrementRetries();
            if (job.getRetries() <= job.getMaxRetries()) {
                long backoffDelayMs = (long) Math.pow(2, job.getRetries()) * 100L;
                job.setStatus(JobStatus.PENDING);
                job.setErrorMessage("Retrying. Error: " + e.getMessage());
                
                retryScheduler.schedule(() -> jobQueue.offer(job.getId()), backoffDelayMs, TimeUnit.MILLISECONDS);
            } else {
                job.setStatus(JobStatus.FAILED);
                job.setErrorMessage("Max retries reached. Root cause: " + e.getMessage());
                triggerCallbacks(job);
            }
            return;
        }
        // Notification runs outside the render try block, so a failed callback never reruns a finished job
        triggerCallbacks(job);
    }

    private void triggerCallbacks(ThumbnailJob job) {
        List<String> urls = callbacks.get(job.getId());
        if (urls == null) return;
        
        for (String url : urls) {
            try {
                deliverCallback(url, job);
            } catch (RuntimeException e) {
                System.out.println("CALLBACK FAILED (" + url + ") -> Job: " + job.getId() + " | " + e.getMessage());
            }
        }
    }

    protected void deliverCallback(String url, ThumbnailJob job) {
        System.out.println("NOTIFY CALLBACK URL (" + url + ") -> Job: " + job.getId() + " Status: " + job.getStatus());
    }

    private String calculateIdempotencyKey(String imageId, List<Resolution> resolutions) {
        List<Resolution> sorted = new ArrayList<>(resolutions);
        sorted.sort(Comparator.comparingInt(Resolution::getWidth).thenComparingInt(Resolution::getHeight));
        
        StringBuilder sb = new StringBuilder(imageId);
        for (Resolution res : sorted) {
            sb.append("|").append(res.toString());
        }

        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(sb.toString().getBytes(StandardCharsets.UTF_8));
            StringBuilder hexString = new StringBuilder();
            for (byte b : hash) {
                String hex = Integer.toHexString(0xff & b);
                if (hex.length() == 1) hexString.append('0');
                hexString.append(hex);
            }
            return hexString.toString().substring(0, 16);
        } catch (Exception e) {
            return String.valueOf(sb.toString().hashCode());
        }
    }

    public void shutdown() {
        workerPool.shutdownNow();
        retryScheduler.shutdownNow();
    }
}

public class Main {
    public static void main(String[] args) throws Exception {
        System.out.println("=== JAVA THUMBNAIL SERVICE DEMO ===");
        ThumbnailService service = new ThumbnailService(2, new HighQualityImageProcessor());

        List<Resolution> resolutions = Arrays.asList(
            new Resolution(150, 150),
            new Resolution(300, 300),
            new Resolution(600, 600)
        );

        String imageId = "profile_pic_2026";
        String callbackUrl = "https://myapi.com/webhooks/thumbnails";

        System.out.println("Submitting image processing job...");
        String jobId = service.submitJob(imageId, resolutions, callbackUrl);
        System.out.println("Job submitted. Generated Job ID: " + jobId);

        // Retrieve job status
        ThumbnailJob job = service.getJobStatus(jobId);
        System.out.println("Initial Job Status: " + job.getStatus());

        // Wait a bit for processing to progress (mocking asynchronous delay)
        System.out.println("Waiting for asynchronous workers to process...");
        Thread.sleep(1500);

        ThumbnailJob finalJobState = service.getJobStatus(jobId);
        System.out.println("Final Job Status: " + finalJobState.getStatus());
        System.out.println("Generated paths: " + finalJobState.getGeneratedPaths());
        if (finalJobState.getErrorMessage() != null) {
            System.out.println("Errors encountered: " + finalJobState.getErrorMessage());
        }

        // Test idempotency
        System.out.println("Submitting identical job to test idempotency...");
        String duplicateJobId = service.submitJob(imageId, resolutions, callbackUrl);
        System.out.println("Duplicate request Job ID: " + duplicateJobId + " (Matches original: " + duplicateJobId.equals(jobId) + ")");

        service.shutdown();

        // Two simultaneous resubmits of the same failed job must enqueue it only once
        ThumbnailService failing = new ThumbnailService(1, (img, res) -> { throw new RuntimeException("Always fails."); });
        String failedId = failing.submitJob("broken_image", Arrays.asList(new Resolution(64, 64)), null);
        long deadline = System.currentTimeMillis() + 5000;
        while (failing.getJobStatus(failedId).getStatus() != JobStatus.FAILED && System.currentTimeMillis() < deadline) {
            Thread.sleep(50);
        }
        System.out.println("Broken job status: " + failing.getJobStatus(failedId).getStatus());

        CountDownLatch startGate = new CountDownLatch(1);
        AtomicInteger winners = new AtomicInteger();
        Thread[] resubmitters = new Thread[2];
        for (int i = 0; i < resubmitters.length; i++) {
            resubmitters[i] = new Thread(() -> {
                try {
                    startGate.await();
                    if (failing.resubmitFailed(failedId)) winners.incrementAndGet();
                } catch (InterruptedException ignored) { }
            });
            resubmitters[i].start();
        }
        startGate.countDown();
        for (Thread t : resubmitters) t.join();
        System.out.println("Simultaneous resubmits that enqueued the failed job: " + winners.get() + " (expected 1)");
        while (failing.getJobStatus(failedId).getStatus() != JobStatus.FAILED && System.currentTimeMillis() < deadline + 10000) {
            Thread.sleep(50);
        }
        System.out.println("Retries after the resubmitted job failed again: " + failing.getJobStatus(failedId).getRetries() + " (expected 4)");
        failing.shutdown();

        // A throwing callback must not mark a good job failed or rerun it
        ThumbnailService noisy = new ThumbnailService(1, new FastImageProcessor()) {
            @Override
            protected void deliverCallback(String url, ThumbnailJob job) { throw new RuntimeException("webhook down"); }
        };
        String noisyId = noisy.submitJob("avatar", Arrays.asList(new Resolution(64, 64)), "https://myapi.com/hook");
        Thread.sleep(500);
        System.out.println("Status after a throwing callback: " + noisy.getJobStatus(noisyId).getStatus() + ", retries: " + noisy.getJobStatus(noisyId).getRetries());
        noisy.shutdown();
        System.out.println("=== END OF DEMO ===");
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum JobStatus {
  PENDING = "PENDING",
  PROCESSING = "PROCESSING",
  DONE = "DONE",
  FAILED = "FAILED"
}

export interface Resolution {
  width: number;
  height: number;
}

export class ThumbnailJob {
  public id: string;
  public originalImageId: string;
  public resolutions: Resolution[];
  public status: JobStatus = JobStatus.PENDING;
  public retries = 0;
  public maxRetries: number;
  public generatedPaths = new Map<string, string>();
  public errorMessage: string | null = null;
  public createdAtMs: number;

  constructor(id: string, originalImageId: string, resolutions: Resolution[], maxRetries: number) {
    this.id = id;
    this.originalImageId = originalImageId;
    this.resolutions = [...resolutions];
    this.maxRetries = maxRetries;
    this.createdAtMs = Date.now();
  }

  // Compare-and-set: only the caller that sees the expected status can change it
  public compareAndSetStatus(expected: JobStatus, next: JobStatus): boolean {
    if (this.status !== expected) return false;
    this.status = next;
    return true;
  }
}

export interface ImageProcessor {
  process(imageId: string, res: Resolution): Promise<string>;
}

export class HighQualityImageProcessor implements ImageProcessor {
  public async process(imageId: string, res: Resolution): Promise<string> {
    await new Promise(resolve => setTimeout(resolve, 100)); // processing mock latency
    if (Math.random() < 0.15) {
      throw new Error("Transcoder failed to load image buffers.");
    }
    return "/storage/thumbnails/hq_" + imageId + "_" + res.width + "x" + res.height + ".jpg";
  }
}

export class FastImageProcessor implements ImageProcessor {
  public async process(imageId: string, res: Resolution): Promise<string> {
    return "/storage/thumbnails/fast_" + imageId + "_" + res.width + "x" + res.height + ".jpg";
  }
}

export class ThumbnailService {
  private jobs = new Map<string, ThumbnailJob>();
  private jobQueue: string[] = [];
  private callbacks = new Map<string, string[]>();
  private isRunning = true;
  private readonly maxRetries = 3;

  constructor(private readonly processor: ImageProcessor, workerCount = 2) {
    for (let i = 0; i < workerCount; i++) {
      this.runWorker();
    }
  }

  public submitJob(imageId: string, resolutions: Resolution[], callbackUrl?: string): string {
    const jobId = this.calculateIdempotencyKey(imageId, resolutions);

    if (callbackUrl) {
      if (!this.callbacks.has(jobId)) {
        this.callbacks.set(jobId, []);
      }
      this.callbacks.get(jobId)!.push(callbackUrl);
    }

    if (this.jobs.has(jobId)) {
      this.resubmitFailed(jobId);
      return jobId;
    }

    const newJob = new ThumbnailJob(jobId, imageId, resolutions, this.maxRetries);
    this.jobs.set(jobId, newJob);
    this.enqueue(jobId);

    return jobId;
  }

  // Check and flip happen in one synchronous step, so only one caller enqueues the failed job
  public resubmitFailed(jobId: string): boolean {
    const job = this.jobs.get(jobId);
    if (!job || !job.compareAndSetStatus(JobStatus.FAILED, JobStatus.PENDING)) {
      return false;
    }
    job.errorMessage = null;
    job.retries = 0; // a resubmitted job earns its full retry budget again
    this.enqueue(jobId);
    return true;
  }

  public getJob(jobId: string): ThumbnailJob | null {
    return this.jobs.get(jobId) || null;
  }

  private enqueue(jobId: string): void {
    this.jobQueue.push(jobId);
  }

  private async dequeue(): Promise<string> {
    while (this.isRunning && this.jobQueue.length === 0) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    return this.jobQueue.shift()!;
  }

  private async runWorker(): Promise<void> {
    while (this.isRunning) {
      const jobId = await this.dequeue();
      if (!jobId) continue;

      const job = this.jobs.get(jobId);
      if (!job) continue;

      await this.processJob(job);
    }
  }

  private async processJob(job: ThumbnailJob): Promise<void> {
    job.status = JobStatus.PROCESSING;

    try {
      for (const res of job.resolutions) {
        const resultPath = await this.processor.process(job.originalImageId, res);
        job.generatedPaths.set(res.width + "x" + res.height, resultPath);
      }
      job.status = JobStatus.DONE;
    } catch (err: any) {
      job.retries++;
      if (job.retries <= job.maxRetries) {
        const backoffDelay = Math.pow(2, job.retries) * 100;
        job.status = JobStatus.PENDING;
        job.errorMessage = "Retrying after timeout: " + err.message;
        
        setTimeout(() => this.enqueue(job.id), backoffDelay);
      } else {
        job.status = JobStatus.FAILED;
        job.errorMessage = "Max retries reached. Error: " + err.message;
        this.triggerCallbacks(job);
      }
      return;
    }
    // Notification runs outside the render try block, so a failed callback never reruns a finished job
    this.triggerCallbacks(job);
  }

  private triggerCallbacks(job: ThumbnailJob): void {
    const urls = this.callbacks.get(job.id);
    if (!urls) return;

    for (const url of urls) {
      try {
        this.deliverCallback(url, job);
      } catch (err: any) {
        console.log("CALLBACK FAILED (" + url + ") -> Job: " + job.id + " | " + err.message);
      }
    }
  }

  protected deliverCallback(url: string, job: ThumbnailJob): void {
    console.log("TRIGGER CALLBACK URL (" + url + ") -> Job: " + job.id + " Status: " + job.status);
  }

  private calculateIdempotencyKey(imageId: string, resolutions: Resolution[]): string {
    const sorted = [...resolutions].sort((a, b) => a.width - b.width || a.height - b.height);
    const key = imageId + ":" + sorted.map(r => r.width + "x" + r.height).join(",");
    
    let hash = 0;
    for (let i = 0; i < key.length; i++) {
      hash = (hash << 5) - hash + key.charCodeAt(i);
      hash = hash & hash;
    }
    return Math.abs(hash).toString(16);
  }

  public shutdown(): void {
    this.isRunning = false;
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS THUMBNAIL SERVICE DEMO ===");
  const service = new ThumbnailService(new HighQualityImageProcessor(), 2);

  const resolutions: Resolution[] = [
    { width: 100, height: 100 },
    { width: 250, height: 250 }
  ];

  const jobId = service.submitJob("user_avatar_55", resolutions, "https://webhook.org/target");
  console.log(\`Submitted avatar job with ID: \${jobId}\`);

  console.log("Waiting for processing...");
  await new Promise(resolve => setTimeout(resolve, 1000));

  const job = service.getJob(jobId);
  console.log(\`Final status of job: \${job?.status}\`);
  console.log(\`Paths: \${JSON.stringify(Array.from(job?.generatedPaths.entries() || []))}\`);

  service.shutdown();

  // Two resubmits of the same failed job must enqueue it only once
  const failing = new ThumbnailService({ process: async () => { throw new Error("Always fails."); } }, 1);
  const failedId = failing.submitJob("broken_image", [{ width: 64, height: 64 }]);
  const deadline = Date.now() + 5000;
  while (failing.getJob(failedId)!.status !== JobStatus.FAILED && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  console.log(\`Broken job status: \${failing.getJob(failedId)!.status}\`);
  const winners = [failing.resubmitFailed(failedId), failing.resubmitFailed(failedId)].filter(Boolean).length;
  console.log(\`Resubmits that enqueued the failed job: \${winners} (expected 1)\`);
  while (failing.getJob(failedId)!.status !== JobStatus.FAILED && Date.now() < deadline + 10000) {
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  console.log(\`Retries after the resubmitted job failed again: \${failing.getJob(failedId)!.retries} (expected 4)\`);
  failing.shutdown();

  // A throwing callback must not mark a good job failed or rerun it
  class NoisyService extends ThumbnailService {
    protected deliverCallback(_url: string, _job: ThumbnailJob): void {
      throw new Error("webhook down");
    }
  }
  const noisy = new NoisyService({ process: async () => "/storage/thumbnails/avatar.jpg" }, 1);
  const noisyId = noisy.submitJob("avatar", [{ width: 64, height: 64 }], "https://webhook.org/hook");
  await new Promise(resolve => setTimeout(resolve, 500));
  console.log(\`Status after a throwing callback: \${noisy.getJob(noisyId)!.status}, retries: \${noisy.getJob(noisyId)!.retries}\`);
  noisy.shutdown();
  console.log("=== END OF TS DEMO ===");
}
runDemo();


`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import queue
import threading
import hashlib
import random
from enum import Enum
from typing import Dict, List, Optional

class JobStatus(Enum):
    PENDING = "PENDING"
    PROCESSING = "PROCESSING"
    DONE = "DONE"
    FAILED = "FAILED"

class Resolution:
    def __init__(self, width: int, height: int):
        self.width = width
        self.height = height

    def __str__(self) -> str:
        return f"{self.width}x{self.height}"

class ThumbnailJob:
    def __init__(self, job_id: str, original_image_id: str, resolutions: List[Resolution], max_retries: int):
        self.id = job_id
        self.original_image_id = original_image_id
        self.resolutions = list(resolutions)
        self.status = JobStatus.PENDING
        self.retries = 0
        self.max_retries = max_retries
        self.generated_paths: Dict[str, str] = {}
        self.error_message: Optional[str] = None
        self.created_at_ms = int(time.time() * 1000)

from abc import ABC, abstractmethod

class ImageProcessor(ABC):
    @abstractmethod
    def process(self, image_id: str, res: Resolution) -> str:
        pass

class HighQualityImageProcessor(ImageProcessor):
    def process(self, image_id: str, res: Resolution) -> str:
        time.sleep(0.1) # Simulate CPU intensive processing
        if random.random() < 0.15:
            raise RuntimeError("Transcoding thread experienced write buffer block.")
        return "/storage/thumbnails/hq_" + image_id + "_" + str(res) + ".jpg"

class FastImageProcessor(ImageProcessor):
    def process(self, image_id: str, res: Resolution) -> str:
        return "/storage/thumbnails/fast_" + image_id + "_" + str(res) + ".jpg"

class ThumbnailService:
    def __init__(self, processor: ImageProcessor, worker_count: int = 2):
        self.processor = processor
        self.jobs: Dict[str, ThumbnailJob] = {}
        self.job_queue = queue.Queue()
        self.callbacks: Dict[str, List[str]] = {}
        self.is_running = True
        self.max_retries = 3
        self.workers: List[threading.Thread] = []
        self.lock = threading.RLock()

        for _ in range(worker_count):
            t = threading.Thread(target=self._run_worker, daemon=True)
            t.start()
            self.workers.append(t)

    def submit_job(self, image_id: str, resolutions: List[Resolution], callback_url: Optional[str] = None) -> str:
        job_id = self._calculate_idempotency_key(image_id, resolutions)

        with self.lock:
            if callback_url:
                if job_id not in self.callbacks:
                    self.callbacks[job_id] = []
                self.callbacks[job_id].append(callback_url)

            if job_id in self.jobs:
                self.resubmit_failed(job_id)
                return job_id

            new_job = ThumbnailJob(job_id, image_id, resolutions, self.max_retries)
            self.jobs[job_id] = new_job
            self.job_queue.put(job_id)

            return job_id

    def resubmit_failed(self, job_id: str) -> bool:
        # The status check and the flip to PENDING happen under one lock, so only one
        # of several simultaneous callers enqueues the failed job.
        with self.lock:
            job = self.jobs.get(job_id)
            if job is None or job.status != JobStatus.FAILED:
                return False
            job.status = JobStatus.PENDING
            job.error_message = None
            job.retries = 0  # a resubmitted job earns its full retry budget again
            self.job_queue.put(job_id)
            return True

    def get_job(self, job_id: str) -> Optional[ThumbnailJob]:
        with self.lock:
            return self.jobs.get(job_id)

    def _run_worker(self) -> None:
        while self.is_running:
            try:
                job_id = self.job_queue.get(timeout=0.2)
            except queue.Empty:
                continue

            with self.lock:
                job = self.jobs.get(job_id)
            if job:
                self._process_job(job)
            self.job_queue.task_done()

    def _process_job(self, job: ThumbnailJob) -> None:
        with self.lock:
            job.status = JobStatus.PROCESSING

        try:
            for res in job.resolutions:
                result_path = self.processor.process(job.original_image_id, res)
                with self.lock:
                    job.generated_paths[str(res)] = result_path
            with self.lock:
                job.status = JobStatus.DONE
        except Exception as e:
            with self.lock:
                job.retries += 1
                should_retry = job.retries <= job.max_retries

            if should_retry:
                backoff_delay = (2 ** job.retries) * 0.1
                with self.lock:
                    job.status = JobStatus.PENDING
                    job.error_message = "Retrying. Error: " + str(e)
                
                def delayed_enqueue():
                    time.sleep(backoff_delay)
                    self.job_queue.put(job.id)
                threading.Thread(target=delayed_enqueue, daemon=True).start()
            else:
                with self.lock:
                    job.status = JobStatus.FAILED
                    job.error_message = "Max retries reached. Cause: " + str(e)
                self._trigger_callbacks(job)
            return
        # Notification runs outside the render try block, so a failed callback never reruns a finished job
        self._trigger_callbacks(job)

    def _trigger_callbacks(self, job: ThumbnailJob) -> None:
        with self.lock:
            urls = self.callbacks.get(job.id, [])
        for url in urls:
            try:
                self._deliver_callback(url, job)
            except Exception as exc:
                print("CALLBACK FAILED (" + url + ") -> Job: " + job.id + " | " + str(exc))

    def _deliver_callback(self, url: str, job: ThumbnailJob) -> None:
        print("TRIGGER CALLBACK URL (" + url + ") -> Job: " + job.id + " Status: " + job.status.value)

    def _calculate_idempotency_key(self, image_id: str, resolutions: List[Resolution]) -> str:
        sorted_res = sorted(resolutions, key=lambda r: (r.width, r.height))
        raw_key = image_id + ":" + ",".join([str(r) for r in sorted_res])
        return hashlib.sha256(raw_key.encode("utf-8")).hexdigest()[:16]

    def shutdown(self) -> None:
        self.is_running = False

# ─── PYTHON RUNNER / TEST DRIVER ──────────────────────────────────────────────
if __name__ == '__main__':
    print("=== PYTHON THUMBNAIL SERVICE DEMO ===")
    service = ThumbnailService(HighQualityImageProcessor(), worker_count=2)

    res_list = [Resolution(128, 128), Resolution(512, 512)]
    jid = service.submit_job("cover_photo_xyz", res_list, "https://webhook.org/cover")
    print(f"Submitted photo cover job: {jid}")

    time.sleep(1.5)

    job = service.get_job(jid)
    print(f"Final job status: {job.status.value}")
    print(f"Generated resolutions: {job.generated_paths}")

    service.shutdown()

    # Two simultaneous resubmits of the same failed job must enqueue it only once
    class AlwaysFailingProcessor(ImageProcessor):
        def process(self, image_id: str, res: Resolution) -> str:
            raise RuntimeError("Always fails.")

    failing = ThumbnailService(AlwaysFailingProcessor(), worker_count=1)
    failed_id = failing.submit_job("broken_image", [Resolution(64, 64)])
    deadline = time.time() + 5
    while failing.get_job(failed_id).status != JobStatus.FAILED and time.time() < deadline:
        time.sleep(0.05)
    print(f"Broken job status: {failing.get_job(failed_id).status.value}")

    gate = threading.Barrier(2)
    results = []
    def resubmit():
        gate.wait()
        results.append(failing.resubmit_failed(failed_id))
    threads = [threading.Thread(target=resubmit) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    print(f"Simultaneous resubmits that enqueued the failed job: {sum(results)} (expected 1)")
    while failing.get_job(failed_id).status != JobStatus.FAILED and time.time() < deadline + 10:
        time.sleep(0.05)
    print(f"Retries after the resubmitted job failed again: {failing.get_job(failed_id).retries} (expected 4)")
    failing.shutdown()

    # A throwing callback must not mark a good job failed or rerun it
    class NoisyService(ThumbnailService):
        def _deliver_callback(self, url: str, job: ThumbnailJob) -> None:
            raise RuntimeError("webhook down")

    noisy = NoisyService(FastImageProcessor(), worker_count=1)
    noisy_id = noisy.submit_job("avatar", [Resolution(64, 64)], "https://webhook.org/hook")
    time.sleep(0.5)
    print(f"Status after a throwing callback: {noisy.get_job(noisy_id).status.value}, retries: {noisy.get_job(noisy_id).retries}")
    noisy.shutdown()
    print("=== END OF PYTHON DEMO ===")
`;

export const content: ProblemContent = {
  slug: "67-thumbnail-service",
  quickCard: {
    kind: "lld",
    entities: [
      "ThumbnailService",
      "ThumbnailJob",
      "ImageProcessor",
      "HighQualityImageProcessor",
      "FastImageProcessor",
      "Resolution",
    ],
    patterns: [
      { pattern: "Strategy", where: "`ImageProcessor` swaps `HighQualityImageProcessor` and `FastImageProcessor` without touching queue code." },
      { pattern: "Producer-Consumer", where: "`submitJob()` enqueues job ids on a `BlockingQueue` and a fixed worker pool takes them off." },
      { pattern: "Idempotent Consumer", where: "A job id built from the image and sorted resolutions collapses duplicate requests onto one job." },
    ],
    keyIdea: "Derive the job id from content, not time. Hash the image id plus the sorted resolution list so identical requests share one job, and re-queue transient failures after a growing delay instead of retrying hot.",
    hazard: "Tight retries on a flaky transcoder, or two resubmits of one failed job. Retries back off by `2^retries * baseline` until `FAILED`, and `resubmitFailed()` is a compare-and-set so only one resubmit enqueues.",
    extensions: [
      "Persist job state so a restart can resume PENDING jobs instead of losing the in-memory queue.",
      "Swap the `LinkedBlockingQueue` for a `PriorityBlockingQueue` so small requests are not stuck behind large batches.",
      "Replace the console log in `triggerCallbacks()` with signed webhook delivery that has its own retry.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Two clients ask for the same image, one with 150 and 300 pixels and one with 150, 300 and 600. What does the job id do here?",
        answer: "calculateIdempotencyKey hashes the image id plus the whole sorted resolution list, so these are two different jobs and the 150 and 300 variants are rendered twice. Sorting only protects against order, not against overlap. To share work I would key each variant as image id plus Resolution and let a job be a group of variant tasks. The cost is more map entries and a join step before the callback fires.",
        level: "senior",
      },
      {
        question: "A caller submits an image that is already DONE and passes a new callback URL. Does it get notified?",
        answer: "No. submitJob adds the URL to the callbacks map and returns the existing id, but triggerCallbacks only runs at the end of processJob, which already happened. The caller waits for a call that never comes. The fix is in the existing branch of submitJob. After registering the URL, check getStatus and if the job is DONE or FAILED, notify that one URL right away. Race risk is a job finishing between the check and the add, so notify after adding.",
        level: "senior",
      },
      {
        question: "resubmitFailed wins the FAILED to PENDING flip. Will the job get its full three retries again?",
        answer: "Yes. The winning branch of resubmitFailed now clears the error message and calls resetRetries before offering the job, so the next failure starts the backoff chain from zero. Without the reset, retries ended above maxRetries and the job went straight back to FAILED after one attempt. The remaining gap is that a job that is permanently broken can be resubmitted forever, so I would cap total resubmits or require a changed input. A test fails the job, resubmits, and expects four more attempts.",
        level: "senior",
      },
      {
        question: "You replace the console log in triggerCallbacks with a real webhook call that can throw. What goes wrong?",
        answer: "processJob now calls triggerCallbacks after the render try and catch, and triggerCallbacks catches a failure per URL through deliverCallback. So a thrown delivery error is logged and cannot send a DONE job back to PENDING for a second render. What remains is that a failed webhook is simply lost. I would give delivery its own retry with backoff and a persisted outbox, so rendering state and notification state stay independent.",
        level: "senior",
      },
      {
        question: "How do you test the backoff and the FAILED path without random failures or real sleeping?",
        answer: "HighQualityImageProcessor fails by Math.random, so I would not use it in tests. ImageProcessor is a single method, so a test passes a small fake that throws the first N calls and then returns a path. For timing, retryScheduler is created inside ThumbnailService, so I would inject it and use a manual scheduler. Then I assert delays of 200, 400 and 800 milliseconds from 2 to the power retries times 100, and the FAILED status after the fourth failure.",
        level: "senior",
      },
      {
        question: "A flood of uploads arrives. The queue is unbounded. How do you add back-pressure without breaking submitJob?",
        answer: "Swap jobQueue for a bounded LinkedBlockingQueue and use offer with its boolean result. But submitJob has already stored the job with putIfAbsent, so a rejected offer would leave a PENDING job that no worker will ever see. On rejection I would remove the job from jobs and callbacks and throw a busy error that the API maps to a retry later response. Retries from retryScheduler also use offer, so a full queue must push them back with another delay instead of dropping them.",
        level: "staff",
      },
      {
        question: "You run five service instances reading one shared upload stream. What must change for jobs to stay correct?",
        answer: "jobs, jobQueue and callbacks are all local, so each instance would hold different truth. Store jobs in a table keyed by the content hash, so putIfAbsent becomes insert if absent. Use a durable queue. Workers must claim a job with a conditional update from PENDING to PROCESSING, because processJob today uses a plain setStatus and two instances would both render. Delivery becomes at least once, which is safe only because the output path is deterministic from image id and resolution and a second write overwrites the same file.",
        level: "staff",
      },
    ],
  },
  title: "Thumbnail Service",
  order: 67,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & System Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Scope (In-Scope)</h3>
            <ul>
              <li><strong>Asynchronous Job Queueing</strong>: Offloads image transcoding from the API gateway using an in-memory Blocking Queue and worker pool.</li>
              <li><strong>Idempotent Operations</strong>: Uses hashes computed from original Image IDs and Target Resolutions to reuse existing jobs.</li>
              <li><strong>Robust Exponential Back-off Retries</strong>: Automatically re-schedules failed sub-jobs with adaptive back-off.</li>
              <li><strong>Atomic State Updates & Event callbacks</strong>: Maintains strict thread safety and pushes callbacks to webhook endpoints on completion.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Physical Image Resizing & Compression</strong>: Mocks pixel rendering pipelines and image decoders (like libjpeg).</li>
              <li><strong>Webhooks / Dynamic Load Balancing</strong>: Simple console webhook logging replaces fully qualified web hook endpoints.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Class Diagram & Entity Relationships",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>The service accepts jobs through an API-facing method, buffers them in a blocking queue, and lets a worker pool pull work using a pluggable image processor. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Thumbnail Service  ·  UML Class Diagram
================================================================================================================

              ┌───────────────────────────────────────────────────────┐
              │                   ThumbnailService                    │
              ├───────────────────────────────────────────────────────┤
              │ - jobs: ConcurrentHashMap<String, ThumbnailJob>       │
              │ - jobQueue: BlockingQueue<String>                     │
              │ - callbacks: Map<String, List<String>>                │
              │ - workerPool: ExecutorService                         │
              │ - retryScheduler: ScheduledExecutorService            │
              ├───────────────────────────────────────────────────────┤
              │ + submitJob(imageId, res, cb)  «AHA idempotency key»  │
              │ + getJobStatus(id)                                    │
              │ - processJob(job)  «AHA back-off retry»               │
              │ - calculateIdempotencyKey(...)                        │
              └───────────────────────────┬───────────────────────────┘
                                          │
                      ┌───────────────────┴───────────────────┬───────────────────────────┬─────────────────────────┐
                      │ tracks                                │ uses                      │ targets                 │ state
                      ▼                                       ▼                           ▼                         ▼
  ┌───────────────────────────────────────┐     ┌──────────────────────────┐     ┌────────────────┐     ┌──────────────────────┐
  │             ThumbnailJob              │     │       «interface»        │     │   Resolution   │     │        «enum»        │
  ├───────────────────────────────────────┤     │      ImageProcessor      │     ├────────────────┤     │      JobStatus       │
  │ - id, originalImageId: String         │     ├──────────────────────────┤     │ - width: int   │     ├──────────────────────┤
  │ - resolutions: List<Resolution>       │     │ + process(imageId, res)  │     │ - height: int  │     │ PENDING, PROCESSING  │
  │ - status: JobStatus  retries: int     │     └─────────────△────────────┘     └────────────────┘     │ DONE, FAILED         │
  │ - generatedPaths: Map<String,String>  │                   ┊                                         └──────────────────────┘
  └───────────────────────────────────────┘       implements  ┊
                                                              ┊
                                           ┌──────────────────┴───────────────────┐
                                           ┊                                      ┊
                            ┌──────────────┴─────────────┐        ┌───────────────┴───────────────┐
                            │ HighQualityImageProcessor  │        │      FastImageProcessor       │
                            ├────────────────────────────┤        ├───────────────────────────────┤
                            │ + process(...)  «hq path»  │        │ + process(...)  «fast scale»  │
                            └────────────────────────────┘        └───────────────────────────────┘

  AHA: idempotency key = hash(imageId + SORTED resolutions) -> same work collapses onto ONE job, even across
  concurrent callers. On transient failure the worker re-queues after 2^retries * baseline, capped by maxRetries,
  so a struggling transcoder gets geometric back-off instead of a tight retry storm.

  Legend:   ──▶ association    △ implements    «interface» strategy    «enum» job states
`} />
          <ul>
            <li><strong>ThumbnailService</strong>: Owns the job registry, the blocking queue, the worker pool, and the retry scheduler.</li>
            <li><strong>ImageProcessor strategy</strong>: Workers call an interface, so high-quality and fast transcoders swap without touching queue logic.</li>
            <li><strong>ThumbnailJob</strong>: Carries status, retry count, and the generated paths per resolution, acting as the shared unit of state.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Patterns & SOLID Principles",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Strategy Pattern (Image Processing Strategy)</strong>:
              Decouples the image processing step (<code>HighQualityImageProcessor</code>, which can fail at random to exercise retries, vs <code>FastImageProcessor</code>, which never fails) from the worker execution pool, facilitating runtime swappability and adhering to OCP.
            </li>
            <li><strong><Link prefetch={false} href="/machine-coding/design-patterns/blockingqueue" className="content-internal-link">Producer-Consumer Pattern</Link></strong>: Drives task processing using concurrent threads consuming jobs from a shared blocking queue.</li>
            <li><strong>Idempotent Consumer Pattern</strong>: Prevents duplicating resource-intensive image compression tasks for the same requested dimensions.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: <code>ImageProcessor</code> implementations do the resizing, <code>ThumbnailJob</code> holds the job state, and <code>ThumbnailService</code> owns queueing, retries and callbacks. File uploads and webhook delivery are out of scope, so they have no classes.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Idempotency Keys & Exponential Back-off Retries",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Two ideas keep this service correct under duplicate requests and flaky transcoders: a deterministic idempotency key and a capped exponential back-off.</p>
          <h3>Deterministic Idempotency Keys</h3>
          <p>The same image requested at the same resolutions must not be transcoded twice, even if two clients fire the request at once. The aha moment is that the key is derived from content, not from time or a random id. The service sorts the resolution list into a canonical order, concatenates it with the image id, and hashes the result. Because sorting removes ordering differences, two requests that ask for the same work always collapse onto the same key and therefore the same job.</p>
          <h3>Capped Exponential Back-off</h3>
          <p>Transcoding can fail transiently when a buffer or network blip occurs. Retrying immediately would hammer a struggling dependency, so each failed attempt waits <code>2^retries</code> times a baseline before re-queueing. The delay grows geometrically, which spreads load during an incident, and a maximum retry count prevents an unprocessable image from cycling forever. On exceeding the cap the job is marked failed and the callback fires once.</p>
          <ol>
            <li>Canonicalize the resolution list by sorting it.</li>
            <li>Hash image id plus resolutions into a stable job key.</li>
            <li>Reuse an existing job for that key, or enqueue a new one.</li>
            <li>On failure, re-queue after a growing delay until the cap is hit.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Stateless Retry Delays & Queue Workers</h3>
          <ol>
            <li><strong>Idempotency Verification & Registration</strong>:
              <ol type="a">
                <li>Receive image uploading events containing required target output dimensions.</li>
                <li>Compute a SHA-256 hash of the image metadata. If the hash exists and matches an active job, link the callback to the existing job and return.</li>
                <li>Otherwise, create a new pending job, insert it into the tracking index, and push the ID into the processing queue.</li>
                <li>If the existing job is FAILED, call <code>resubmitFailed()</code>, which atomically flips FAILED to PENDING, resets the retry count and enqueues the job only for the one caller that wins the flip.</li>
              </ol>
            </li>
            <li><strong>Exponential Back-off Rescheduling</strong>:
              <ol type="a">
                <li>If image buffer resizing fails due to transient faults, increment the retry counter.</li>
                <li>Verify if the retry count is under the maximum limit. If yes, calculate a delayed schedule: <code>{"delay = 2 ^ retries * baseline"}</code>.</li>
                <li>Re-queue the job after the calculated delay. If the retry limit is exceeded, update the job status to <code>FAILED</code> and invoke error callbacks.</li>
              </ol>
            </li>
          </ol>
        </div>
      ),
    },
    {
      type: "concurrency-strategy",
      title: "Concurrency & Thread Safety Strategy",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>
            Ensuring reliable processing under heavy load:
          </p>
          <ul>
            <li><strong>Concurrent Collections</strong>: Stores active job metadata and callbacks in concurrent hash maps to prevent race conditions during updates. The Java <code>submitJob</code> registers a job with <code>putIfAbsent</code>, so two callers that send the same request at once still create one job. The Python blueprint holds its lock around the same check, and TypeScript runs it as one synchronous step.</li>
            <li><strong>Atomic Failed-Job Resubmit</strong>: Resubmitting a failed job must enqueue it once even when two callers arrive together. In Java, <code>resubmitFailed()</code> calls <code>ThumbnailJob.compareAndSetStatus(FAILED, PENDING)</code>, a synchronized check and flip, and only the caller that wins it clears the error and offers the id to the queue. Python does the status check, the flip and the enqueue under its service lock, and TypeScript does them in one synchronous step. The driver releases two threads at once on a job that always fails and prints that exactly one resubmit enqueued it.</li>
            <li><strong>Blocking Queue Hand-Off</strong>: The service is a <Link prefetch={false} href="/machine-coding/design-patterns/blockingqueue" className="content-internal-link">Producer-Consumer and Blocking Queue</Link> design. In Java, <code>submitJob</code> offers job ids to a <code>LinkedBlockingQueue</code> and each worker blocks on <code>take()</code>. Python uses an unbounded <code>queue.Queue</code> read with <code>get(timeout=0.2)</code>, and TypeScript re-checks an array every 50 ms. Nothing bounds the queue, so a flood of submissions is never slowed.</li>
            <li><strong>Fixed Worker Pool</strong>: In the style of the <Link prefetch={false} href="/machine-coding/design-patterns/threadpool" className="content-internal-link">Thread Pool Pattern</Link>, the Java service starts <code>threadCount</code> workers from <code>Executors.newFixedThreadPool</code> and each one loops on the queue. Retries are re-queued by a separate single thread scheduler, and <code>shutdown</code> calls <code>shutdownNow</code> on both so workers blocked in <code>take()</code> are interrupted and exit.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Complete Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Production reference implementations demonstrating thread pools, blocking queues, back-off retry logic, and webhook callbacks in Java, TypeScript, and Python.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>A thumbnail service is an async job-processing system, so it connects to other queue, worker, and media problems.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/51-package-manager" className="content-internal-link">Package Manager</Link> shares dependency-driven job scheduling.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/65-image-gallery" className="content-internal-link">Image Gallery</Link> consumes the generated thumbnails downstream.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/08-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> shares back-pressure concerns under load.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> swaps image processors behind one interface.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates job state, image processing, and orchestration.</li>
          </ul>
        </div>
      ),
    },
  ],
};
