// Shapes and requests for the map and course file version control (php/mapfiles/*.php).

export interface IMapFileCheckout {
  userId: number;
  userName: string;
  date: string;
  comment: string | null;
}

export interface IMapFileVersion {
  version: number;
  originalFileName: string;
  fileSize: number;
  sha256: string;
  comment: string | null;
  createdByUserId: number;
  createdByName: string;
  createdDate: string;
}

export interface IMapFile {
  mapId: number;
  name: string;
  description: string | null;
  fileName: string;
  currentVersion: number;
  checkedOut: IMapFileCheckout | null;
  versions: IMapFileVersion[];
}

export interface IUntrackedMapFile {
  fileName: string;
  fileSize: number;
  modifiedDate: string;
  canImport: boolean;
}

export interface IMapFilesResponse {
  userId: number;
  isAdmin: boolean;
  // May upload, change and stop version control of files of this kind:
  // Kartritare for map files, administrators and Arrangemangsansvarig for
  // course files.
  canEdit: boolean;
  maps: IMapFile[];
  untrackedFiles: IUntrackedMapFile[];
}

export type MapFileAction =
  | { action: 'checkout'; mapId: number; comment?: string }
  | { action: 'undoCheckout'; mapId: number }
  | { action: 'restore'; mapId: number; version: number; force?: boolean }
  | { action: 'edit'; mapId: number; name: string; description?: string }
  | { action: 'import'; fileName: string; name?: string; description?: string };

// Map files live in kartfiler, course files in banfiler. The PHP endpoints are
// shared and pick the folder from ?type=.
export type FileKind = 'map' | 'course';

// i18n namespace of each kind; the course texts override the map texts.
export const fileKindTextNamespace = { map: 'mapfiles', course: 'coursefiles' } as const;

// Must match the extensions in MAPFILES_TYPES in php/include/mapfiles.php.
export const allowedFileExtensions: Record<FileKind, string[]> = {
  map: [
    'ocd',
    'omap',
    'xmap',
    'ocad',
    'pdf',
    'zip',
    '7z',
    'png',
    'jpg',
    'jpeg',
    'gif',
    'tif',
    'tiff',
    'tfw',
    'jgw',
    'pgw',
    'wld',
    'kmz',
    'kml',
    'gpx',
    'mbtiles',
    'geojson',
    'ocdbak',
    'crt'
  ],
  course: ['ocd', 'ocdbak', 'ppen', 'xml', 'pdf', 'zip', '7z', 'gpx', 'kml', 'kmz']
};

// Adds ?type= to an endpoint URL. Map files are the default, so their URLs stay as they were.
export const withFileKind = (url: string, kind: FileKind): string =>
  kind === 'map' ? url : `${url}${url.includes('?') ? '&' : '?'}type=${kind}`;

export const fileExtension = (fileName: string): string => {
  const index = fileName.lastIndexOf('.');
  return index < 0 ? '' : fileName.substring(index + 1).toLowerCase();
};

export const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} kB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
};

const errorMessage = async (response: Response): Promise<string> => {
  try {
    const json = (await response.json()) as { message?: string };
    if (json?.message) return json.message;
  } catch {
    // Not JSON
  }
  return `${response.status} ${response.statusText}`;
};

// Plain fetch without retries: actions like checkout must not be sent twice.
export const postMapFilesJson = async <T>(
  url: string,
  data: object,
  authorizationHeader: Record<string, string>
): Promise<T> => {
  const response = await fetch(url, {
    method: 'POST',
    cache: 'no-cache',
    credentials: 'include',
    headers: {
      ...authorizationHeader,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest'
    },
    body: JSON.stringify(data)
  });
  if (!response.ok) throw new Error(await errorMessage(response));
  return (await response.json()) as T;
};

export const downloadMapFile = async (
  url: string,
  map: Pick<IMapFile, 'mapId' | 'fileName'>,
  version: number,
  authorizationHeader: Record<string, string>
) => {
  const response = await fetch(url, {
    method: 'POST',
    cache: 'no-cache',
    credentials: 'include',
    headers: {
      ...authorizationHeader,
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest'
    },
    body: JSON.stringify({ mapId: map.mapId, version })
  });
  if (!response.ok) throw new Error(await errorMessage(response));

  const blob = await response.blob();
  const extension = fileExtension(map.fileName);
  const baseName = extension ? map.fileName.substring(0, map.fileName.length - extension.length - 1) : map.fileName;
  const link = document.createElement('a');
  link.href = window.URL.createObjectURL(blob);
  link.download = `${baseName}_v${version}${extension ? '.' + extension : ''}`;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => window.URL.revokeObjectURL(link.href), 10000);
};

export interface IUploadMapFileRequest {
  mapId: number;
  file: File;
  name?: string;
  description?: string;
  comment?: string;
  force?: boolean;
}

// Multipart upload through XMLHttpRequest, so large map files show progress.
export const uploadMapFile = (
  url: string,
  { file, ...fields }: IUploadMapFileRequest,
  authorizationHeader: Record<string, string>,
  onProgress: (percent: number) => void
): Promise<{ mapId: number; version: number }> =>
  new Promise((resolve, reject) => {
    const formData = new FormData();
    Object.entries(fields).forEach(([key, value]) => {
      if (value !== undefined && value !== null) formData.append(key, String(value));
    });
    formData.append('file', file, file.name);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.withCredentials = true;
    Object.entries(authorizationHeader).forEach(([key, value]) => xhr.setRequestHeader(key, value));
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
    xhr.upload.onprogress = event => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      let json: { message?: string; mapId?: number; version?: number } | undefined;
      try {
        json = JSON.parse(xhr.responseText);
      } catch {
        json = undefined;
      }
      if (xhr.status >= 200 && xhr.status < 300 && json?.mapId && json?.version) {
        resolve({ mapId: json.mapId, version: json.version });
      } else {
        reject(new Error(json?.message ?? `${xhr.status} ${xhr.statusText}`));
      }
    };
    xhr.onerror = () => reject(new Error('Network error'));
    xhr.send(formData);
  });
