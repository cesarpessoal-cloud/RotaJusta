import { isSupabaseConfigured, supabase } from './supabase';
import { compressImageToBlob } from '../utils/imageCompression';
import { CourierDocumentFileMeta, CourierDocumentKey } from '../types';

export type StorageMediaFolder = 'profiles' | 'products';

export const COURIER_DOCS_BUCKET = 'documentos-entregadores';
const MAX_COURIER_DOC_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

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

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () =>
      reject(new Error('Não foi possível ler o arquivo selecionado.'));
    reader.readAsDataURL(blob);
  });
}

function isAllowedCourierDocumentFile(file: File): {
  allowed: boolean;
  isPdf: boolean;
} {
  const mime = (file.type || '').toLowerCase();
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const isPdf = mime === 'application/pdf' || ext === 'pdf';
  const isImage =
    mime.startsWith('image/') ||
    ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif'].includes(ext);
  return {
    allowed: isPdf || isImage,
    isPdf,
  };
}

/**
 * Envia foto ou PDF do documento do entregador para o bucket privado
 * "documentos-entregadores" no Supabase Storage, sem exposição pública.
 */
export async function uploadCourierDocumentToPrivateStorage(params: {
  file: File;
  ownerId: string;
  docKey: CourierDocumentKey;
  label: string;
}): Promise<CourierDocumentFileMeta> {
  if (params.file.size > MAX_COURIER_DOC_SIZE_BYTES) {
    throw new Error(
      'Arquivo muito grande. Envie uma imagem ou PDF com no máximo 10 MB.'
    );
  }

  const { allowed, isPdf } = isAllowedCourierDocumentFile(params.file);
  if (!allowed) {
    throw new Error(
      'Formato inválido. Envie apenas foto (JPG, PNG, WEBP) ou arquivo PDF.'
    );
  }

  let uploadBlob: Blob = params.file;
  let contentType = params.file.type || (isPdf ? 'application/pdf' : 'image/jpeg');
  let ext = isPdf ? 'pdf' : 'jpg';
  let compressedFallbackDataUrl: string | undefined;

  if (!isPdf) {
    try {
      const compressed = await compressImageToBlob(params.file, 1280, 0.82);
      uploadBlob = compressed.blob;
      contentType = 'image/jpeg';
      ext = 'jpg';
      compressedFallbackDataUrl = compressed.dataUrl;
    } catch {
      uploadBlob = params.file;
      ext = (params.file.name.split('.').pop() || 'jpg')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '') || 'jpg';
    }
  }

  const safeOwner = sanitizePathSegment(params.ownerId);
  const safeDocKey = sanitizePathSegment(params.docKey);
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  const path = `${safeOwner}/${safeDocKey}-${Date.now()}-${rand}.${ext}`;
  const uploadedAt = new Date().toISOString();

  if (isSupabaseConfigured) {
    let uploadSucceeded = false;

    const { error: initialError } = await supabase.storage
      .from(COURIER_DOCS_BUCKET)
      .upload(path, uploadBlob, {
        contentType,
        cacheControl: '300',
        upsert: true,
      });

    if (!initialError) {
      uploadSucceeded = true;
    } else {
      const msg = (initialError.message || '').toLowerCase();
      if (msg.includes('not found') || msg.includes('bucket')) {
        try {
          const { error: createErr } = await supabase.storage.createBucket(
            COURIER_DOCS_BUCKET,
            {
              public: false,
              fileSizeLimit: MAX_COURIER_DOC_SIZE_BYTES,
            }
          );
          if (
            !createErr ||
            createErr.message?.toLowerCase().includes('already')
          ) {
            const { error: retryErr } = await supabase.storage
              .from(COURIER_DOCS_BUCKET)
              .upload(path, uploadBlob, {
                contentType,
                cacheControl: '300',
                upsert: true,
              });
            if (!retryErr) {
              uploadSucceeded = true;
            }
          }
        } catch {
          // Ignore bucket creation permissions if managed in Supabase Dashboard
        }
      }
    }

    if (uploadSucceeded) {
      return {
        docKey: params.docKey,
        label: params.label,
        bucket: COURIER_DOCS_BUCKET,
        path,
        fileName: params.file.name,
        mimeType: contentType,
        sizeBytes: uploadBlob.size,
        uploadedAt,
      };
    }
  }

  // Fallback seguro caso o bucket privado ainda não possua política RLS para upload anônimo
  let fallbackDataUrl = compressedFallbackDataUrl;
  if (!fallbackDataUrl && uploadBlob.size <= 350 * 1024) {
    fallbackDataUrl = await readBlobAsDataUrl(uploadBlob);
  }

  if (!fallbackDataUrl) {
    throw new Error(
      'Não foi possível gravar o documento no bucket privado "documentos-entregadores". Verifique as permissões do Supabase Storage ou envie uma imagem de até 350 KB.'
    );
  }

  return {
    docKey: params.docKey,
    label: params.label,
    bucket: COURIER_DOCS_BUCKET,
    path,
    fileName: params.file.name,
    mimeType: contentType,
    sizeBytes: uploadBlob.size,
    uploadedAt,
    fallbackDataUrl,
  };
}

/**
 * Gera um link seguro temporário (Signed URL válida por tempo limitado) para o Admin
 * visualizar o documento privado armazenado em "documentos-entregadores".
 */
export async function createCourierDocumentSignedUrl(
  doc: CourierDocumentFileMeta,
  expiresInSeconds = 300
): Promise<{
  url: string;
  expiresInSeconds: number;
  isTemporarySignedUrl: boolean;
}> {
  if (isSupabaseConfigured && doc.path) {
    const targetBucket = doc.bucket || COURIER_DOCS_BUCKET;
    const { data, error } = await supabase.storage
      .from(targetBucket)
      .createSignedUrl(doc.path, expiresInSeconds);

    if (!error && data?.signedUrl) {
      return {
        url: data.signedUrl,
        expiresInSeconds,
        isTemporarySignedUrl: true,
      };
    }
  }

  if (doc.fallbackDataUrl) {
    return {
      url: doc.fallbackDataUrl,
      expiresInSeconds,
      isTemporarySignedUrl: false,
    };
  }

  throw new Error(
    'Não foi possível gerar o link seguro temporário para este documento.'
  );
}

