import { isSupabaseConfigured, supabase } from './supabase';
import { compressImageToBlob } from '../utils/imageCompression';

export type StorageMediaFolder = 'profiles' | 'products';

const DEFAULT_BUCKET_CANDIDATES = [
  'rotajusta-media',
  'rotajusta',
  'images',
  'media',
  'avatars',
  'products',
  'public',
  'uploads',
];

let cachedWorkingBucket: string | null = null;

function sanitizePathSegment(raw?: string): string {
  const clean = (raw || 'anon')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
  return clean || 'anon';
}

function buildUniqueStoragePath(
  folder: StorageMediaFolder,
  ownerId?: string
): string {
  const safeOwner = sanitizePathSegment(ownerId);
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${folder}/${safeOwner}/${Date.now()}-${rand}.jpg`;
}

async function resolveCandidateBuckets(): Promise<string[]> {
  if (cachedWorkingBucket) {
    return [cachedWorkingBucket];
  }

  const ordered = new Set<string>();
  const envBucket = (
    import.meta.env.VITE_SUPABASE_STORAGE_BUCKET as string | undefined
  )?.trim();
  if (envBucket) {
    ordered.add(envBucket);
  }

  try {
    const { data: buckets } = await supabase.storage.listBuckets();
    if (Array.isArray(buckets)) {
      // Prefer public buckets first
      for (const b of buckets) {
        if (b?.name && b.public) ordered.add(b.name);
      }
      for (const b of buckets) {
        if (b?.name) ordered.add(b.name);
      }
    }
  } catch {
    // Ignore listBuckets permission failure under anon role
  }

  for (const candidate of DEFAULT_BUCKET_CANDIDATES) {
    ordered.add(candidate);
  }

  return Array.from(ordered);
}

/**
 * Comprime a imagem para JPEG leve e envia ao Supabase Storage configurado,
 * retornando a URL pública do arquivo. Se o projeto ainda não tiver um bucket
 * acessível para upload anônimo, tenta criar o bucket público e, em último caso,
 * faz fallback seguro para JPEG compactado local.
 */
export async function uploadImageToSupabaseStorage(params: {
  file: File;
  folder: StorageMediaFolder;
  ownerId?: string;
  maxWidth?: number;
  quality?: number;
}): Promise<string> {
  const { blob, dataUrl } = await compressImageToBlob(
    params.file,
    params.maxWidth ?? (params.folder === 'profiles' ? 420 : 800),
    params.quality ?? 0.8
  );

  if (!isSupabaseConfigured) {
    return dataUrl;
  }

  const path = buildUniqueStoragePath(params.folder, params.ownerId);
  const candidates = await resolveCandidateBuckets();

  for (const bucket of candidates) {
    try {
      const { error } = await supabase.storage
        .from(bucket)
        .upload(path, blob, {
          contentType: 'image/jpeg',
          cacheControl: '3600',
          upsert: true,
        });

      if (!error) {
        cachedWorkingBucket = bucket;
        const { data: publicUrlData } = supabase.storage
          .from(bucket)
          .getPublicUrl(path);
        if (publicUrlData?.publicUrl) {
          return publicUrlData.publicUrl;
        }
      }
    } catch {
      // Try next candidate bucket
    }
  }

  // Attempt creating a default public bucket if none matched
  try {
    const fallbackBucket =
      (
        import.meta.env.VITE_SUPABASE_STORAGE_BUCKET as string | undefined
      )?.trim() || 'rotajusta-media';
    const { error: createErr } = await supabase.storage.createBucket(
      fallbackBucket,
      { public: true }
    );
    if (!createErr || createErr.message?.toLowerCase().includes('already')) {
      const { error: retryErr } = await supabase.storage
        .from(fallbackBucket)
        .upload(path, blob, {
          contentType: 'image/jpeg',
          cacheControl: '3600',
          upsert: true,
        });
      if (!retryErr) {
        cachedWorkingBucket = fallbackBucket;
        const { data: publicUrlData } = supabase.storage
          .from(fallbackBucket)
          .getPublicUrl(path);
        if (publicUrlData?.publicUrl) {
          return publicUrlData.publicUrl;
        }
      }
    }
  } catch {
    // Ignore bucket creation error when restricted by RLS
  }

  console.warn(
    '[RotaJusta Storage] Não foi possível gravar no bucket do Supabase Storage; utilizando imagem comprimida.'
  );
  return dataUrl;
}
