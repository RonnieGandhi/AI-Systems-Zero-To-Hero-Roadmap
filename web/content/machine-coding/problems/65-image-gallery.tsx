import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Image Gallery";
export const summary = "Design an image gallery app supporting album creation, image upload with metadata, hierarchical folder organization, tag-based search, and shared album access.";
export const category = "Media";
export const difficulty = 2;
export const keyFocus = "Metadata, Folder Structure";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.nio.charset.StandardCharsets;
import java.security.InvalidKeyException;
import java.security.NoSuchAlgorithmException;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import java.util.stream.Collectors;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

class ExifMetadata {
    private final long fileSizeBytes;
    private final int widthPixels;
    private final int heightPixels;
    private final String cameraModel;
    private final double gpsLatitude;
    private final double gpsLongitude;

    public ExifMetadata(long fileSizeBytes, int widthPixels, int heightPixels, String cameraModel, double gpsLatitude, double gpsLongitude) {
        this.fileSizeBytes = fileSizeBytes;
        this.widthPixels = widthPixels;
        this.heightPixels = heightPixels;
        this.cameraModel = cameraModel;
        this.gpsLatitude = gpsLatitude;
        this.gpsLongitude = gpsLongitude;
    }

    public long getFileSizeBytes() { return fileSizeBytes; }
    public int getWidthPixels() { return widthPixels; }
    public int getHeightPixels() { return heightPixels; }
    public String getCameraModel() { return cameraModel; }
    public double getGpsLatitude() { return gpsLatitude; }
    public double getGpsLongitude() { return gpsLongitude; }
}

class Image {
    private final String id;
    private final String filename;
    private final String filePath;
    private final long uploadTimeMs;
    private final Set<String> tags;
    private final ExifMetadata exifMetadata;
    private final String folderId;

    public Image(String id, String filename, String filePath, long uploadTimeMs, Set<String> tags, ExifMetadata exifMetadata, String folderId) {
        this.id = id;
        this.filename = filename;
        this.filePath = filePath;
        this.uploadTimeMs = uploadTimeMs;
        this.tags = new HashSet<>(tags);
        this.exifMetadata = exifMetadata;
        this.folderId = folderId;
    }

    public String getId() { return id; }
    public String getFilename() { return filename; }
    public String getFilePath() { return filePath; }
    public long getUploadTimeMs() { return uploadTimeMs; }
    public Set<String> getTags() { return Collections.unmodifiableSet(tags); }
    public ExifMetadata getExifMetadata() { return exifMetadata; }
    public String getFolderId() { return folderId; }
}

class Folder {
    private final String id;
    private final String name;
    private final String parentId; // null if Root
    private final List<String> subfolderIds;
    private final List<String> imageIds;

    public Folder(String id, String name, String parentId) {
        this.id = id;
        this.name = name;
        this.parentId = parentId;
        this.subfolderIds = new CopyOnWriteArrayList<>();
        this.imageIds = new CopyOnWriteArrayList<>();
    }

    public String getId() { return id; }
    public String getName() { return name; }
    public String getParentId() { return parentId; }
    public List<String> getSubfolderIds() { return subfolderIds; }
    public List<String> getImageIds() { return imageIds; }

    public void addSubfolder(String folderId) {
        subfolderIds.add(folderId);
    }

    public void addImage(String imageId) {
        imageIds.add(imageId);
    }

    public void removeImage(String imageId) {
        imageIds.remove(imageId);
    }
}

class GalleryService {
    private final Map<String, Folder> folders = new HashMap<>();
    private final Map<String, Image> images = new HashMap<>();
    private final Map<String, Set<String>> tagIndex = new HashMap<>();
    private final ReentrantReadWriteLock rwLock = new ReentrantReadWriteLock();
    private final String secretKey = "SuperSecretHMACGalleryKey";
    private static final String ROOT_FOLDER_ID = "ROOT";

    public GalleryService() {
        folders.put(ROOT_FOLDER_ID, new Folder(ROOT_FOLDER_ID, "Root", null));
    }

    public Folder createFolder(String name, String parentId) {
        String actualParent = (parentId == null) ? ROOT_FOLDER_ID : parentId;
        
        rwLock.writeLock().lock();
        try {
            Folder parent = folders.get(actualParent);
            if (parent == null) {
                throw new IllegalArgumentException("Parent folder does not exist.");
            }

            String folderId = UUID.randomUUID().toString();
            Folder newFolder = new Folder(folderId, name, actualParent);
            folders.put(folderId, newFolder);
            parent.addSubfolder(folderId);

            return newFolder;
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    public Image uploadImage(String filename, String filePath, Set<String> tags, ExifMetadata exif, String folderId) {
        String actualFolder = (folderId == null) ? ROOT_FOLDER_ID : folderId;
        
        rwLock.writeLock().lock();
        try {
            Folder target = folders.get(actualFolder);
            if (target == null) {
                throw new IllegalArgumentException("Target folder does not exist.");
            }

            String imageId = UUID.randomUUID().toString();
            Image newImage = new Image(imageId, filename, filePath, System.currentTimeMillis(), tags, exif, actualFolder);
            images.put(imageId, newImage);
            target.addImage(imageId);

            // Populate the tag index (one set add per tag)
            for (String tag : tags) {
                tagIndex.computeIfAbsent(tag.toLowerCase(), k -> new HashSet<>()).add(imageId);
            }

            return newImage;
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    public List<Image> searchImagesByTags(Set<String> queryTags) {
        if (queryTags == null || queryTags.isEmpty()) {
            return Collections.emptyList();
        }

        rwLock.readLock().lock();
        try {
            Set<String> intersectedIds = null;

            for (String tag : queryTags) {
                Set<String> matches = tagIndex.get(tag.toLowerCase());
                if (matches == null || matches.isEmpty()) {
                    return Collections.emptyList(); // AND constraint fails
                }
                if (intersectedIds == null) {
                    intersectedIds = new HashSet<>(matches);
                } else {
                    intersectedIds.retainAll(matches);
                }
            }

            if (intersectedIds == null || intersectedIds.isEmpty()) {
                return Collections.emptyList();
            }

            return intersectedIds.stream()
                .map(images::get)
                .sorted(Comparator.comparingLong(Image::getUploadTimeMs).reversed())
                .collect(Collectors.toList());
        } finally {
            rwLock.readLock().unlock();
        }
    }

    public String generateShareLink(String albumId, long ttlSeconds) {
        rwLock.readLock().lock();
        try {
            if (!folders.containsKey(albumId)) {
                throw new IllegalArgumentException("Target album/folder does not exist.");
            }
        } finally {
            rwLock.readLock().unlock();
        }
        
        long expiryTimeMs = System.currentTimeMillis() + (ttlSeconds * 1000);
        String payload = albumId + ":" + expiryTimeMs;
        String signature = generateHMAC(payload);

        return "https://gallery.app/shared?albumId=" + albumId + "&expires=" + expiryTimeMs + "&sig=" + signature;
    }

    public boolean validateShareLink(String albumId, long expiryTimeMs, String signature) {
        if (System.currentTimeMillis() > expiryTimeMs) {
            return false; // Link expired
        }
        String payload = albumId + ":" + expiryTimeMs;
        String expectedSignature = generateHMAC(payload);
        return constantTimeEquals(expectedSignature, signature);
    }

    public Folder getFolderContents(String folderId) {
        rwLock.readLock().lock();
        try {
            return folders.get(folderId);
        } finally {
            rwLock.readLock().unlock();
        }
    }

    public Image getImage(String imageId) {
        rwLock.readLock().lock();
        try {
            return images.get(imageId);
        } finally {
            rwLock.readLock().unlock();
        }
    }

    private String generateHMAC(String data) {
        try {
            Mac sha256HMAC = Mac.getInstance("HmacSHA256");
            SecretKeySpec secretKeySpec = new SecretKeySpec(secretKey.getBytes(StandardCharsets.UTF_8), "HmacSHA256");
            sha256HMAC.init(secretKeySpec);
            byte[] hash = sha256HMAC.doFinal(data.getBytes(StandardCharsets.UTF_8));
            
            StringBuilder hexString = new StringBuilder();
            for (byte b : hash) {
                String hex = Integer.toHexString(0xff & b);
                if (hex.length() == 1) hexString.append('0');
                hexString.append(hex);
            }
            return hexString.toString();
        } catch (NoSuchAlgorithmException | InvalidKeyException e) {
            throw new RuntimeException("HMAC computation failed", e);
        }
    }

    private boolean constantTimeEquals(String a, String b) {
        if (a == null || b == null) return false;
        if (a.length() != b.length()) return false;
        
        int result = 0;
        for (int i = 0; i < a.length(); i++) {
            result |= a.charAt(i) ^ b.charAt(i);
        }
        return result == 0;
    }
}

public class Main {
    public static void main(String[] args) throws Exception {
        System.out.println("=== JAVA IMAGE GALLERY DEMO ===");
        GalleryService service = new GalleryService();

        // 1. Create album folders
        Folder vacationAlbum = service.createFolder("Vacation 2026", null);
        Folder subFolderPhotos = service.createFolder("Scenery", vacationAlbum.getId());
        System.out.println("Created folder hierarchy structure.");

        // 2. Upload images with EXIF metadata
        ExifMetadata exif1 = new ExifMetadata(5420000L, 4032, 3024, "iPhone 15 Pro", 37.7749, -122.4194);
        Image img1 = service.uploadImage("sunset.png", "/vacation/scenery/sunset.png", 
            new HashSet<>(Arrays.asList("nature", "sunset", "scenery")), exif1, subFolderPhotos.getId());
        System.out.println("Uploaded Sunset Photo to scenery album: " + img1.getId());

        ExifMetadata exif2 = new ExifMetadata(2150000L, 2048, 1536, "Canon EOS", 34.0522, -118.2437);
        Image img2 = service.uploadImage("mountains.jpg", "/vacation/scenery/mountains.jpg", 
            new HashSet<>(Arrays.asList("nature", "mountain", "scenery")), exif2, subFolderPhotos.getId());
        System.out.println("Uploaded Mountains Photo to scenery album: " + img2.getId());

        // 3. Search photos via Multi-Tag AND intersection lookup
        Set<String> searchTags = new HashSet<>(Arrays.asList("nature", "scenery"));
        List<Image> searchResults = service.searchImagesByTags(searchTags);
        System.out.println("Tag search for [nature, scenery] found " + searchResults.size() + " matches:");
        for (Image img : searchResults) {
            System.out.println(" - " + img.getFilename() + " (Camera: " + img.getExifMetadata().getCameraModel() + ")");
        }

        // 4. Stateless share link generation with HMAC validation
        String shareLink = service.generateShareLink(vacationAlbum.getId(), 2); // 2-second TTL expiration
        System.out.println("Generated secure stateless share link:\\n " + shareLink);

        // Parse query params to validate link
        String albumIdParam = vacationAlbum.getId();
        int expiresStart = shareLink.indexOf("expires=") + 8;
        long expiresParam = Long.parseLong(shareLink.substring(expiresStart, shareLink.indexOf("&sig=")));
        String sigParam = shareLink.substring(shareLink.lastIndexOf("sig=") + 4);

        boolean isValidImmediate = service.validateShareLink(albumIdParam, expiresParam, sigParam);
        System.out.println("Validation check immediately: " + (isValidImmediate ? "Valid Access" : "Access Denied"));

        System.out.println("Sleeping 2.5 seconds to force HMAC token expiration...");
        Thread.sleep(2500);

        boolean isValidPostSleep = service.validateShareLink(albumIdParam, expiresParam, sigParam);
        System.out.println("Validation check after expiration: " + (isValidPostSleep ? "Valid Access" : "Access Denied"));
        System.out.println("=== END OF JAVA DEMO ===");
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
import { createHmac } from "crypto";

export interface ExifMetadata {
  fileSizeBytes: number;
  widthPixels: number;
  heightPixels: number;
  cameraModel: string;
  gpsLatitude: number;
  gpsLongitude: number;
}

export interface Image {
  id: string;
  filename: string;
  filePath: string;
  uploadTimeMs: number;
  tags: Set<string>;
  exifMetadata: ExifMetadata;
  folderId: string;
}

export class Folder {
  public id: string;
  public name: string;
  public parentId: string | null;
  public subfolderIds: string[] = [];
  public imageIds: string[] = [];

  constructor(id: string, name: string, parentId: string | null) {
    this.id = id;
    this.name = name;
    this.parentId = parentId;
  }

  public addSubfolder(folderId: string): void {
    this.subfolderIds.push(folderId);
  }

  public addImage(imageId: string): void {
    this.imageIds.push(imageId);
  }
}

class AsyncMutex {
  private queue: (() => void)[] = [];
  private locked = false;

  public async acquire(): Promise<() => void> {
    return new Promise((resolve) => {
      const release = () => {
        if (this.queue.length > 0) {
          const next = this.queue.shift();
          if (next) next();
        } else {
          this.locked = false;
        }
      };

      if (this.locked) {
        this.queue.push(() => resolve(release));
      } else {
        this.locked = true;
        resolve(release);
      }
    });
  }
}

export class GalleryService {
  private folders = new Map<string, Folder>();
  private images = new Map<string, Image>();
  private tagIndex = new Map<string, Set<string>>();
  private secretKey = "SuperSecretHMACGalleryKey";
  private mutex = new AsyncMutex();
  private readonly ROOT_FOLDER_ID = "ROOT";

  constructor() {
    this.folders.set(this.ROOT_FOLDER_ID, new Folder(this.ROOT_FOLDER_ID, "Root", null));
  }

  public async createFolder(name: string, parentId: string | null): Promise<Folder> {
    const release = await this.mutex.acquire();
    try {
      const actualParent = parentId ?? this.ROOT_FOLDER_ID;
      const parentFolder = this.folders.get(actualParent);
      if (!parentFolder) {
        throw new Error("Parent folder does not exist.");
      }

      const folderId = Math.random().toString(36).substring(2, 11);
      const newFolder = new Folder(folderId, name, actualParent);
      
      this.folders.set(folderId, newFolder);
      parentFolder.addSubfolder(folderId);

      return newFolder;
    } finally {
      release();
    }
  }

  public async uploadImage(filename: string, filePath: string, tags: Set<string>, exif: ExifMetadata, folderId: string | null): Promise<Image> {
    const release = await this.mutex.acquire();
    try {
      const actualFolder = folderId ?? this.ROOT_FOLDER_ID;
      const targetFolder = this.folders.get(actualFolder);
      if (!targetFolder) {
        throw new Error("Target folder does not exist.");
      }

      const imageId = Math.random().toString(36).substring(2, 11);
      const newImage: Image = {
        id: imageId,
        filename,
        filePath,
        uploadTimeMs: Date.now(),
        tags: new Set(tags),
        exifMetadata: exif,
        folderId: actualFolder
      };

      this.images.set(imageId, newImage);
      targetFolder.addImage(imageId);

      // One set add per tag in the tag index
      for (const tag of tags) {
        const normalizedTag = tag.toLowerCase();
        if (!this.tagIndex.has(normalizedTag)) {
          this.tagIndex.set(normalizedTag, new Set());
        }
        this.tagIndex.get(normalizedTag)!.add(imageId);
      }

      return newImage;
    } finally {
      release();
    }
  }

  public async searchImagesByTags(queryTags: Set<string>): Promise<Image[]> {
    const release = await this.mutex.acquire();
    try {
      if (queryTags.size === 0) {
        return [];
      }

      let intersectedIds: Set<string> | null = null;

      for (const tag of queryTags) {
        const matches = this.tagIndex.get(tag.toLowerCase());
        if (!matches || matches.size === 0) {
          return []; // AND condition fails immediately
        }
        const narrowed: Set<string> =
          intersectedIds === null
            ? new Set(matches)
            : new Set([...intersectedIds].filter(id => matches.has(id)));
        intersectedIds = narrowed;
      }

      if (!intersectedIds || intersectedIds.size === 0) {
        return [];
      }

      return Array.from(intersectedIds)
        .map(id => this.images.get(id)!)
        .sort((a, b) => b.uploadTimeMs - a.uploadTimeMs);
    } finally {
      release();
    }
  }

  public async generateShareLink(albumId: string, ttlSeconds: number): Promise<string> {
    if (!this.folders.has(albumId)) {
      throw new Error("Target album/folder does not exist.");
    }
    const expiryTimeMs = Date.now() + ttlSeconds * 1000;
    const payload = albumId + ":" + expiryTimeMs;
    const signature = this.generateHMAC(payload);

    return "https://gallery.app/shared?albumId=" + albumId + "&expires=" + expiryTimeMs + "&sig=" + signature;
  }

  public async validateShareLink(albumId: string, expiryTimeMs: number, signature: string): Promise<boolean> {
    if (Date.now() > expiryTimeMs) {
      return false;
    }
    const payload = albumId + ":" + expiryTimeMs;
    const expectedSignature = this.generateHMAC(payload);
    return this.constantTimeEquals(expectedSignature, signature);
  }

  private generateHMAC(data: string): string {
    return createHmac("sha256", this.secretKey).update(data).digest("hex");
  }

  private constantTimeEquals(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    let result = 0;
    for (let i = 0; i < a.length; i++) {
      result |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return result === 0;
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS IMAGE GALLERY DEMO ===");
  const service = new GalleryService();

  const vacationFolder = await service.createFolder("Hawaii Trip", null);
  console.log(\`Created Hawaii folder: \${vacationFolder.id}\`);

  const exif: ExifMetadata = {
    fileSizeBytes: 2048000,
    widthPixels: 1920,
    heightPixels: 1080,
    cameraModel: "Sony Alpha 7",
    gpsLatitude: 21.3069,
    gpsLongitude: -157.8583
  };

  const image = await service.uploadImage("beach.jpg", "/hawaii/beach.jpg", new Set(["ocean", "nature", "beach"]), exif, vacationFolder.id);
  console.log(\`Uploaded Honolulu beach image: \${image.id}\`);

  const matches = await service.searchImagesByTags(new Set(["nature", "beach"]));
  console.log(\`Search for tags [nature, beach] found \${matches.length} images.\`);

  const shareLink = await service.generateShareLink(vacationFolder.id, 1);
  console.log(\`Generated Hawaiian folder share link: \${shareLink}\`);
  console.log("=== END OF TS DEMO ===");
}

runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import uuid
import hmac
import hashlib
import threading
from typing import Dict, List, Set, Optional

class ExifMetadata:
    def __init__(self, file_size_bytes: int, width_pixels: int, height_pixels: int, camera_model: str, gps_latitude: float, gps_longitude: float):
        self.file_size_bytes = file_size_bytes
        self.width_pixels = width_pixels
        self.height_pixels = height_pixels
        self.camera_model = camera_model
        self.gps_latitude = gps_latitude
        self.gps_longitude = gps_longitude

class Image:
    def __init__(self, image_id: str, filename: str, file_path: str, upload_time_ms: int, tags: Set[str], exif_metadata: ExifMetadata, folder_id: str):
        self.id = image_id
        self.filename = filename
        self.file_path = file_path
        self.upload_time_ms = upload_time_ms
        self.tags = set(tags)
        self.exif_metadata = exif_metadata
        self.folder_id = folder_id

class Folder:
    def __init__(self, folder_id: str, name: str, parent_id: Optional[str]):
        self.id = folder_id
        self.name = name
        self.parent_id = parent_id
        self.subfolder_ids: List[str] = []
        self.image_ids: List[str] = []

    def add_subfolder(self, folder_id: str) -> None:
        self.subfolder_ids.append(folder_id)

    def add_image(self, image_id: str) -> None:
        self.image_ids.append(image_id)

class GalleryService:
    def __init__(self):
        self.folders: Dict[str, Folder] = {}
        self.images: Dict[str, Image] = {}
        self.tag_index: Dict[str, Set[str]] = {}
        self.secret_key = "SuperSecretHMACGalleryKey"
        self.ROOT_FOLDER_ID = "ROOT"
        self.lock = threading.RLock()
        
        # Initialize root
        self.folders[self.ROOT_FOLDER_ID] = Folder(self.ROOT_FOLDER_ID, "Root", None)

    def create_folder(self, name: str, parent_id: Optional[str] = None) -> Folder:
        actual_parent = parent_id if parent_id is not None else self.ROOT_FOLDER_ID
        
        with self.lock:
            if actual_parent not in self.folders:
                raise ValueError("Parent folder does not exist.")

            folder_id = str(uuid.uuid4())
            new_folder = Folder(folder_id, name, actual_parent)
            self.folders[folder_id] = new_folder
            self.folders[actual_parent].add_subfolder(folder_id)

            return new_folder

    def upload_image(self, filename: str, file_path: str, tags: Set[str], exif: ExifMetadata, folder_id: Optional[str] = None) -> Image:
        actual_folder = folder_id if folder_id is not None else self.ROOT_FOLDER_ID
        
        with self.lock:
            if actual_folder not in self.folders:
                raise ValueError("Target folder does not exist.")

            image_id = str(uuid.uuid4())
            upload_time_ms = int(time.time() * 1000)
            
            new_image = Image(image_id, filename, file_path, upload_time_ms, tags, exif, actual_folder)
            self.images[image_id] = new_image
            self.folders[actual_folder].add_image(image_id)

            # One set add per tag in the tag index
            for tag in tags:
                normalized_tag = tag.lower()
                if normalized_tag not in self.tag_index:
                    self.tag_index[normalized_tag] = set()
                self.tag_index[normalized_tag].add(image_id)

            return new_image

    def search_images_by_tags(self, query_tags: Set[str]) -> List[Image]:
        if not query_tags:
            return []

        with self.lock:
            intersected_ids: Optional[Set[str]] = None

            for tag in query_tags:
                matches = self.tag_index.get(tag.lower())
                if not matches:
                    return []  # AND query fails immediately
                if intersected_ids is None:
                    intersected_ids = set(matches)
                else:
                    intersected_ids.intersection_update(matches)

            if not intersected_ids:
                return []

            results = [self.images[img_id] for img_id in intersected_ids]
            results.sort(key=lambda img: img.upload_time_ms, reverse=True)
            return results

    def generate_share_link(self, album_id: str, ttl_seconds: int) -> str:
        with self.lock:
            if album_id not in self.folders:
                raise ValueError("Target album/folder does not exist.")
        
        expiry_time_ms = int(time.time() * 1000) + (ttl_seconds * 1000)
        payload = album_id + ":" + str(expiry_time_ms)
        signature = self._generate_hmac(payload)

        return "https://gallery.app/shared?albumId=" + album_id + "&expires=" + str(expiry_time_ms) + "&sig=" + signature

    def validate_share_link(self, album_id: str, expiry_time_ms: int, signature: str) -> bool:
        if int(time.time() * 1000) > expiry_time_ms:
            return False
        
        payload = album_id + ":" + str(expiry_time_ms)
        expected_sig = self._generate_hmac(payload)
        
        return hmac.compare_digest(expected_sig, signature)

    def _generate_hmac(self, data: str) -> str:
        return hmac.new(self.secret_key.encode("utf-8"), data.encode("utf-8"), hashlib.sha256).hexdigest()

# ─── PYTHON RUNNER / TEST DRIVER ──────────────────────────────────────────────
if __name__ == '__main__':
    print("=== PYTHON IMAGE GALLERY DEMO ===")
    service = GalleryService()

    # 1. Setup Folders
    f1 = service.create_folder("Swiss Alps")
    print(f"Created Alpine Folder: {f1.id}")

    # 2. Upload photo
    exif = ExifMetadata(4096000, 3840, 2160, "Sony Alpha 7R", 46.8182, 8.2275)
    img = service.upload_image("skiing.png", "/swiss/skiing.png", {"snow", "adventure", "alps"}, exif, f1.id)
    print(f"Uploaded photo: {img.filename} (ID: {img.id})")

    # 3. Tag Search
    results = service.search_images_by_tags({"snow", "adventure"})
    print(f"Tag search match size: {len(results)}")
    for r in results:
        print(f" - {r.filename} (Path: {r.file_path})")

    # 4. Generate Share link
    link = service.generate_share_link(f1.id, 2)
    print(f"Secure Swiss album share link: {link}")
    print("=== END OF PYTHON DEMO ===")
`;

export const content: ProblemContent = {
  slug: "65-image-gallery",
  quickCard: {
    kind: "lld",
    entities: [
      "GalleryService",
      "Folder",
      "Image",
      "ExifMetadata",
    ],
    patterns: [
      { pattern: "Inverted index", where: "`tagIndex` maps each tag to a set of image ids, so tag search never scans the whole library." },
      { pattern: "Value Object", where: "`ExifMetadata` is immutable and `Image` exposes only read access, so metadata never changes after upload." },
      { pattern: "Single Responsibility", where: "`Folder`, `Image` and `ExifMetadata` only hold data, while `GalleryService` owns the indexes, locking and link signing." },
    ],
    keyIdea: "Multi-tag AND is the intersection of per-tag id sets in `tagIndex`. A tag with no images returns empty at once, and each later tag can only shrink the running set. Share links sign album id plus expiry with HMAC, so no session is stored.",
    hazard: "Tampered or forged share links. The expiry sits inside the HMAC-SHA256 payload, and `validateShareLink()` recomputes the signature and compares in constant time, so a changed expiry fails, and timing probing learns nothing.",
    extensions: [
      "Revoke a link before expiry with a small deny-list checked in `validateShareLink()`.",
      "Search by `ExifMetadata` fields such as camera model or a GPS bounding box using extra indexes.",
      "Delete a folder by walking subfolder and image ids and removing each image from `tagIndex`.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Add delete image. What must change so search stays correct?",
        answer: "There is no delete today, so I would add one under the write lock. It removes the id from images, calls Folder.removeImage on the image's folder, and removes the id from every tagIndex set, using lowercase tags because the index lowercases while Image keeps the original case. Empty tag sets should be dropped. If the tagIndex step is missed, searchImagesByTags maps a stale id to null and the sort throws a NullPointerException.",
        level: "senior",
      },
      {
        question: "Why is the whole upload under one write lock, and could uploads run in parallel?",
        answer: "uploadImage updates three structures, images, the Folder list and tagIndex, and the lock makes them change together, so a search never sees an image whose tags are only half indexed. Since the blueprint stores only a path, the hold time is short. Separate concurrent maps would let searches see partial state. If uploads become heavy, do the file work outside the lock and keep only the three map updates inside it.",
        level: "senior",
      },
      {
        question: "How do you test share link expiry and tampering deterministically?",
        answer: "generateShareLink and validateShareLink read System.currentTimeMillis, so the demo sleeps 2.5 seconds. I would inject a clock into GalleryService. Then a test makes a link with ttl 60, validates it, changes the expiry to a later number and expects false because the HMAC covers albumId and expiry, changes the album id and expects false, then advances the clock past expiry and expects false. No real waiting is needed.",
        level: "senior",
      },
      {
        question: "A shared link leaked. How do you revoke it, and what is wrong with the secret key?",
        answer: "The link is stateless, with a payload of albumId and expiry only, so revoking one link would also revoke every link for the same pair. I would add a random link id into the payload and check it against a deny list in validateShareLink. The secretKey is also a hardcoded string, so I would load it from config and add a key id to the URL, so rotation can keep old keys valid until their links expire.",
        level: "staff",
      },
      {
        question: "Tag search is slow on a popular tag. What do you change in searchImagesByTags?",
        answer: "The loop copies the first query tag's set into intersectedIds and retains the rest, so a query starting with a tag on a million images pays that copy even when another tag has ten. I would sort the query tags by index set size and start from the smallest, and iterate that set checking the others. The result is also fully sorted by upload time, so for big results I would add paging and keep a time ordered structure.",
        level: "staff",
      },
      {
        question: "Users want to move an image to another folder or edit its tags. What is awkward?",
        answer: "Image has final folderId and a private tag copy, so you cannot change it. You build a new Image with the same id, then under the write lock remove the old id from the old Folder, add it to the new Folder, and diff the tag sets against tagIndex. If an exception hits between those steps the structures disagree, so do the validation first and the writes last. Keeping tags mutable behind the lock would be simpler but loses the immutable value benefit.",
        level: "senior",
      },
      {
        question: "The gallery runs on several servers. What stops working and what still works?",
        answer: "The HashMap structures and the ReentrantReadWriteLock live in one process, so each server would have its own images and tagIndex, and uploads on one are invisible to searches on another. Move the metadata to a database and the tag index to a search service, with a unique constraint for folder ids. Share links still work across nodes with no session state, as long as every node holds the same secretKey, which is the benefit of HMAC.",
        level: "staff",
      },
    ],
  },
  title: "Image Gallery",
  order: 65,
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
              <li><strong>Hierarchical Parent-Child Folder Tree</strong>: Represents multi-level directories with each folder holding its parent id plus the ids of its subfolders and images.</li>
              <li><strong>Tag-Based Index Intersect</strong>: A tag lookup is O(1) per tag, and multi-tag "AND" search intersects those sets without scanning the whole library.</li>
              <li><strong>Rich EXIF Media Metadata Store</strong>: Stores file size, pixel dimensions, GPS coordinates, and camera model with each image.</li>
              <li><strong>HMAC Cryptographic Shared Links</strong>: Encodes the album id and expiry in the link itself, validated statelessly by recomputing the signature.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Concrete Blob Transcoding Engines</strong>: Omits real-time video/image compression algorithms, dynamic resolution resizing, and chunk loaders.</li>
              <li><strong>Network-level CDN and S3 integrations</strong>: Simulates local file path identifiers instead of implementing actual S3 API adapters or cloud bucket uploaders.</li>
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
          <p>The service owns the folder tree, the image store, and an inverted tag index, all behind a read-write lock. A folder links to its subfolders and images by id, and each image carries its EXIF value object and tag set. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Image Gallery  ·  UML Class Diagram
================================================================================================================

                               ┌──────────────────────────────────────────────────┐
                               │                  GalleryService                  │
                               ├──────────────────────────────────────────────────┤
                               │ - folders: Map<String, Folder>                   │
                               │ - images: Map<String, Image>                     │
                               │ - tagIndex: Map<String, Set<String>>             │
                               │ - rwLock: ReentrantReadWriteLock                 │
                               │ - secretKey: String                              │
                               ├──────────────────────────────────────────────────┤
                               │ + uploadImage(..)  + createFolder(..)            │
                               │ + searchImagesByTags(tags)  «AHA set intersect»  │
                               │ + generateShareLink(album, ttl)  «AHA HMAC»      │
                               │ + validateShareLink(..)                          │
                               └─────────────────────────┬────────────────────────┘
                                                         │
                  ┌──────────────────────────────────────┼───────────────────────────────────────┐
                  │ owns tree                            │ stores & indexes                      │ describes
                  ▼                                      ▼                                       ▼
  ┌───────────────────────────────┐      ┌───────────────────────────────┐      ┌─────────────────────────────────┐
  │            Folder             │      │             Image             │      │             «value»             │
  ├───────────────────────────────┤      ├───────────────────────────────┤      │          ExifMetadata           │
  │ - id, name, parentId          │      │ - id, filename, filePath      │      ├─────────────────────────────────┤
  │ - subfolderIds: List<String>  │      │ - uploadTimeMs: long          │      │ - fileSizeBytes, width, height  │
  │ - imageIds: List<String>      │      │ - tags: Set<String>           │      │ - cameraModel                   │
  └───────────────────────────────┘      │ - exifMetadata: ExifMetadata  │      │ - gpsLatitude, gpsLongitude     │
                                         │ - folderId: String            │      └─────────────────────────────────┘
                                         └───────────────────────────────┘

  Folder ── references ──▶ subfolder ids + image ids   ·   Image ── carries ──▶ ExifMetadata
  tagIndex: tag ──▶ Set<imageId>   (multi-tag AND = set intersection)

  AHA: multi-tag AND = INTERSECTION of per-tag id sets. Any empty posting list short-circuits to empty,
  and each further tag can only shrink the running set. Share links are STATELESS: sign (album:expiry)
  with HMAC+secret, validate by recomputing and comparing in CONSTANT time -> unforgeable, no server session.

  Legend:   ──▶ owns/stores/carries    rwLock: concurrent readers    «value» immutable EXIF
`} />
          <ul>
            <li><strong>Folder</strong>: References subfolders and images by id, forming a tree.</li>
            <li><strong>Inverted tag index</strong>: <code>tagIndex</code> maps each tag to a set of image ids for fast multi-tag intersection.</li>
            <li><strong>ExifMetadata</strong>: A value object holding file size, dimensions, camera model, and GPS.</li>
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
            <li><strong>Inverted Index Design</strong>: Avoids linear scanning by mapping each tag directly to the set of matching image ids, so each tag lookup is O(1).</li>
            <li><strong>Value Object</strong>: <code>ExifMetadata</code> is immutable in the Java blueprint and <code>Image</code> offers only getters, so recorded metadata cannot drift after upload.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: <code>Folder</code>, <code>Image</code> and <code>ExifMetadata</code> only hold data, while <code>GalleryService</code> owns indexing, locking and link signing.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Inverted Tag Intersection & Stateless Share Links",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Two ideas give the gallery its speed and its safety: an inverted index that turns multi-tag search into set intersection, and a signed link that proves access without any server-side session.</p>
          <h3>Multi-Tag Search As Set Intersection</h3>
          <p>Scanning every image for every tag would be linear in the library size. Instead each tag maps to the set of image ids carrying it, so an AND query becomes the intersection of a few small sets. The aha moment is short-circuiting: if any tag has an empty posting list the whole AND is empty and the search returns immediately, and each further tag can only shrink the running result. Intersecting the rarest tag first would bound the work by that tag, which is a natural extension.</p>
          <h3>Stateless Access Via Signed Tokens</h3>
          <p>A share link must grant access without the server storing a row per link. The service builds a payload of album id and expiry, then signs it with HMAC using a secret only the server knows. Anyone can read the parameters but nobody can forge the signature, so validation is a pure recomputation: hash the payload again and compare. Because the expiry is inside the signed payload, a tampered expiry invalidates the signature, which is what makes the link both self-describing and unforgeable.</p>
          <h3>Comparing Signatures Safely</h3>
          <p>Signature comparison runs in constant time rather than bailing at the first mismatched character. This closes a timing side channel where an attacker could otherwise learn the correct signature byte by byte from response-time differences.</p>
          <ol>
            <li>Look up the posting set for each query tag.</li>
            <li>Return empty if any tag is missing, otherwise intersect the sets in turn.</li>
            <li>Sign album id and expiry with HMAC to mint a share link.</li>
            <li>Validate by recomputing the HMAC and comparing in constant time.</li>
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
          <h3>Intersection Searching & Stateless Shared Access</h3>
          <ol>
            <li><strong>Multi-Tag "AND" Set Intersect Search</strong>:
              <ol type="a">
                <li>Receive list of search tags (e.g. <code>{"{Nature, Hills}"}</code>).</li>
                <li>Fetch matched set lists for each individual tag from the index map. If any tag has zero entries, immediately exit with empty results.</li>
                <li>Intersect the sets sequentially, dropping non-matching image IDs.</li>
                <li>Hydrate match identifiers into Image records, sorted newest upload first.</li>
              </ol>
            </li>
            <li><strong>Stateless HMAC Link Generation</strong>:
              <ol type="a">
                <li>Concatenate target <code>albumId</code> and absolute expiry timestamp to form a payload key string.</li>
                <li>Generate an HMAC-SHA256 signature hash of the payload using the private server-side security secret.</li>
                <li>Append the album id, expiry and signature as request URL parameters.</li>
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
            Uploads, folder creation and tag searches all touch the same maps, so the service guards them with one lock per language.
          </p>
          <ul>
            <li><strong>Java</strong>: A <code>ReentrantReadWriteLock</code> guards <code>folders</code>, <code>images</code> and <code>tagIndex</code>. <code>createFolder()</code> and <code>uploadImage()</code> take the write lock, so the image, folder entry and every tag set change together. Searches and lookups take the read lock and run in parallel. The maps themselves are plain <code>HashMap</code> instances, and the lock is what protects them.</li>
            <li><strong>TypeScript</strong>: An <code>AsyncMutex</code> serializes folder creation, uploads and searches across awaits.</li>
            <li><strong>Python</strong>: A single <code>RLock</code> covers every read and write of the shared dictionaries.</li>
            <li><strong>Share links</strong>: Signing and validation read only the immutable secret key, so they need no lock beyond the folder existence check.</li>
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
          <p>Production reference implementations demonstrating nested folders, O(1) multi-tag queries, and stateless HMAC links in Java, TypeScript, and Python.</p>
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
          <p>An image gallery is a folder tree plus inverted-index search problem, so it connects to other catalog, tagging, and sharing designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/57-email-client" className="content-internal-link">Email Client</Link> shares folder hierarchy and inverted-index search.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/67-thumbnail-service" className="content-internal-link">Thumbnail Service</Link> shares media metadata and content pipelines.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/66-music-playlist" className="content-internal-link">Music Playlist</Link> shares tag-driven organization of media items.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> keeps data holders apart from the service that indexes and signs.</li>
          </ul>
        </div>
      ),
    },
  ],
};
