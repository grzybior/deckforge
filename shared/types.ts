export interface LocalFile { path: string; name: string; size: number }
export type SearchSource = 'youtube' | 'ytmusic';
export interface YtResult { id: string; title: string; uploader: string; duration: number | null; cached: boolean }
export interface YtTrack { id: string; title: string; uploader: string; duration: number | null }
export interface YtPlaylist { id: string; title: string; tracks: YtTrack[] }
export interface YtProgress { id: string; percent: number }
export interface CacheInfo { files: number; bytes: number }
export interface CachePolicy { limitBytes: number; protect: string[] } // identyfikatory filmów

// ---------- biblioteka ----------
export type SourceType = 'local' | 'youtube';
export type TrackStatus = 'available' | 'unavailable' | 'pending';
/** Skompresowany przebieg: 4 tablice bajtów (amplituda, bas, środek, góra) zapisane w base64. */
export interface WaveformPeaks { points: number; peak: string; low: string; mid: string; high: string }
export interface HotCue { index: number; time: number; label: string; color: string }
export interface SavedLoop { start: number; end: number; beats: number | null }

export interface TrackMetadata {
  id: string;
  sourceType: SourceType;
  pathOrUrl: string; // ścieżka pliku albo https://www.youtube.com/watch?v=ID
  title: string;
  artist: string;
  duration: number | null; // sekundy
  status: TrackStatus;
  errorReason?: string;
  bpm: number | null;
  originalBpm: number | null;
  bpmLocked: boolean;
  beatGridOffset: number;
  key: string | null; // np. "A minor"
  camelot: string | null; // np. "8A"
  waveformPeaks: WaveformPeaks | null;
  hotCues: HotCue[];
  savedLoops: SavedLoop[];
  analyzedAt: number | null;
  loudnessDb?: number | null; // uproszczone LUFS; brak pola = utwór sprzed 1.4
  autoGainDb?: number;
  firstSoundTime?: number; // koniec ciszy na początku
  autoCueTime?: number; // pierwsze mocne uderzenie
  keepPeaks?: boolean; // tylko przy zapisie: waveform jest już w bazie
}

export interface PlaylistFile {
  version: 1;
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  tracks: TrackMetadata[];
}
export interface PlaylistSummary { id: string; name: string; count: number; updatedAt: number }

export interface Availability {
  status: 'available' | 'unavailable' | 'unknown'; // unknown = błąd przejściowy (sieć, limit)
  duration: number | null;
  reason?: string;
  rateLimited?: boolean;
}

// ---------- aktualizacje ----------
export interface YtDlpUpdateStatus {
  phase: 'idle' | 'checking' | 'downloading' | 'verifying' | 'updated' | 'up-to-date' | 'error';
  progress: number;
  message: string;
  version?: string;
  indeterminate?: boolean;
}
export interface AppUpdateStatus {
  phase: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error' | 'unconfigured';
  progress: number;
  message: string;
  version?: string;
}
export interface UpdateSettings { autoUpdateYtDlp: boolean; genericUrl: string }

// ---------- zewnętrzne narzędzia ----------
export const TOOL_NAMES = ['yt-dlp', 'deno', 'ffmpeg'] as const;
export type ToolName = (typeof TOOL_NAMES)[number];
export interface ToolStatus { state: 'ready' | 'missing' | 'invalid'; version: string | null; path: string | null; source: 'app' | 'system' | null }
export interface ToolsStatus { online: boolean; tools: Record<ToolName, ToolStatus> }

// ---------- audio ----------
export interface OutputSettings {
  masterSink: string; // '' = domyślne urządzenie Windows
  masterLabel: string;
  cueSink: string; // 'off' = brak odsłuchu
  cueLabel: string;
  cueChannels: 'auto' | '1-2' | '3-4';
}

// ---------- MIDI ----------
export type BindingMode = 'button' | 'absolute' | 'relative-2c' | 'relative-64';
export interface MidiBinding {
  type: 'note' | 'cc' | 'pitchbend';
  channel: number; // 0-15
  number: number;
  control: string;
  mode: BindingMode;
  invert?: boolean;
  takeover?: boolean; // soft takeover: czekaj, aż gałka "dogoni" wartość w programie
  lsb?: number; // numer CC młodszego bajtu (kontrolki 14-bit)
}
export interface MidiLed { control: string; channel: number; note: number; on: number; off: number }
export interface MidiMapping {
  name: string;
  match: string[]; // fragmenty nazwy urządzenia
  jogTicksPerRev?: number;
  init?: number[][];
  shutdown?: number[][];
  vu?: { deck: 'a' | 'b'; status: number; data: number }[];
  audioMatch?: string; // nazwa wbudowanej karty dźwiękowej
  bindings: MidiBinding[];
  leds?: MidiLed[];
}

export type AutoCueMode = 'off' | 'silence' | 'beat';
export type KeyLockQuality = 'eco' | 'normal' | 'high';
export type RecordFormat = 'mp3' | 'wav';
export interface AutomixSettings {
  duration: number; lead: number; autoSync: boolean; loopList: boolean;
  order: 'list' | 'harmonic'; bpmTolerance: 6 | 10; bassSwap: boolean; returnLimit: number; // %
}
export interface Preferences {
  loadLock: boolean; autoGain: boolean; autoCue: AutoCueMode;
  keyLockQuality: KeyLockQuality; recordFormat: RecordFormat; automix: AutomixSettings;
  cacheLimitGb: 0 | 2 | 5 | 10; cacheProtectPlaylist: boolean; // 0 = bez limitu
  acceptedDisclaimer: boolean;
}
export interface SessionTrackEntry {
  playedAt: string; // HH:MM:SS
  offsetFromSessionStart: string; // HH:MM:SS
  deck: 'A' | 'B';
  title: string;
  artist: string;
  bpm: number | null;
  camelot: string | null;
  sourceType: SourceType;
  pathOrUrl: string;
}
export interface BackupSummary { createdAt: string; playlists: number; tracks: number; settings: string[] }
export interface KeyboardConfig { version: 1; step: number; bindings: Record<string, string> }

export interface DjApi {
  pickFiles(): Promise<LocalFile[]>;
  registerDropped(file: File): Promise<LocalFile | null>;
  readFile(path: string): Promise<ArrayBuffer>;
  fileExists(path: string): Promise<boolean>;

  ytSearch(query: string, source: SearchSource): Promise<YtResult[]>;
  ytDownload(urlOrId: string): Promise<YtTrack>;
  ytRead(id: string): Promise<ArrayBuffer>;
  ytCancel(id: string): Promise<void>;
  ytCheck(id: string): Promise<Availability>;
  ytPlaylist(url: string): Promise<YtPlaylist>;
  onYtProgress(cb: (p: YtProgress) => void): () => void;
  cacheInfo(): Promise<CacheInfo>;
  clearCache(): Promise<CacheInfo>;
  cachePolicy(policy: CachePolicy): Promise<CacheInfo>;
  clearUnusedCache(protect: string[]): Promise<CacheInfo>;
  addHistory(sessionStart: number, entry: SessionTrackEntry): Promise<void>;

  playlists(): Promise<PlaylistSummary[]>;
  loadPlaylist(id: string): Promise<PlaylistFile>;
  savePlaylist(p: PlaylistFile): Promise<void>;
  removePlaylist(id: string): Promise<void>;
  exportPlaylist(p: PlaylistFile): Promise<string | null>;
  importPlaylist(): Promise<PlaylistFile | null>;

  checkForUpdates(): Promise<void>;
  downloadUpdate(): Promise<void>;
  installUpdateAndRestart(): Promise<void>;
  getAppVersion(): Promise<string>;
  updateYtDlp(): Promise<void>;
  getYtDlpVersion(): Promise<string | null>;
  updateState(): Promise<{ ytdlp: YtDlpUpdateStatus; app: AppUpdateStatus }>;
  onYtDlpUpdateStatus(cb: (s: YtDlpUpdateStatus) => void): () => void;
  onAppUpdateStatus(cb: (s: AppUpdateStatus) => void): () => void;
  updateSettings(): Promise<UpdateSettings>;
  setUpdateSettings(patch: Partial<UpdateSettings>): Promise<UpdateSettings>;

  loadPreferences(): Promise<Preferences | null>;
  savePreferences(p: Preferences): Promise<void>;
  exportSetlist(entries: SessionTrackEntry[]): Promise<string | null>;
  backupCreate(localStorage: Record<string, string>): Promise<string | null>;
  backupRestore(): Promise<{ localStorage: Record<string, string> } | null>;
  relaunch(): Promise<void>;
  recordDir(): Promise<string>;
  pickRecordDir(): Promise<string>;
  recordStart(format: RecordFormat, sampleRate: number): Promise<string>;
  recordChunk(bytes: Uint8Array): Promise<void>;
  recordStop(): Promise<string | null>;
  onRecordFinalize(cb: () => void): () => void;
  loadKeyboard(): Promise<KeyboardConfig | null>;
  saveKeyboard(c: KeyboardConfig): Promise<void>;
  loadOutput(): Promise<OutputSettings | null>;
  saveOutput(o: OutputSettings): Promise<void>;

  toolsStatus(rescan?: boolean): Promise<ToolsStatus>;
  toolsInstallDropped(tool: ToolName, file: File): Promise<ToolsStatus>;
  toolsPickFile(tool: ToolName): Promise<ToolsStatus | null>;
  toolsOpenBinFolder(): Promise<void>;
  toolsRemove(tool: ToolName): Promise<ToolsStatus>;
  toolsSetOnline(online: boolean): Promise<ToolsStatus>;
  openExternalUrl(url: string): Promise<void>;

  midiPresets(): Promise<MidiMapping[]>;
  midiLoadUser(): Promise<Record<string, MidiMapping>>;
  midiSaveUser(all: Record<string, MidiMapping>): Promise<void>;
}
