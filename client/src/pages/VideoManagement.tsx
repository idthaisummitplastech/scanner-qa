import React, { useState, useEffect, useRef } from 'react';
import { apiRequest, formatBytes, resolveApiUrl } from '../utils/api';
import { BarcodeFolder, FolderVideo } from '../types';
import { useAuth } from '../context/AuthContext';
import { VideoModal } from '../components/VideoModal';
import { ConfirmModal } from '../components/ConfirmModal';
import { Skeleton } from '../components/Skeleton';
import { detectAutoPlantFromGps, PlantCode } from '../utils/plantLocation';
import { 
  FolderPlus, 
  UploadCloud, 
  Folder, 
  FileVideo, 
  Image as ImageIcon,
  Play, 
  Trash2, 
  Edit3, 
  X, 
  RefreshCw, 
  AlertCircle, 
  CheckCircle2, 
  Search,
  HardDrive,
  Loader2,
  FolderDown,
  FileCheck,
  Timer,
  Eye,
  GripVertical,
  ChevronUp,
  ChevronDown
} from 'lucide-react';

interface VideoManagementProps {
  forcedPlant?: PlantCode;
}

export const VideoManagement: React.FC<VideoManagementProps> = ({ forcedPlant }) => {
  const { user, can } = useAuth();
  const canManageVideos = can('videos.manage');
  const [folders, setFolders] = useState<BarcodeFolder[]>([]);
  const [selectedFolder, setSelectedFolder] = useState<BarcodeFolder | null>(null);
  const [folderVideos, setFolderVideos] = useState<FolderVideo[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  // Modals state
  const [isCreateFolderModalOpen, setIsCreateFolderModalOpen] = useState(false);
  const [isEditFolderModalOpen, setIsEditFolderModalOpen] = useState(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [activePreviewVideo, setActivePreviewVideo] = useState<FolderVideo | null>(null);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);

  // Delete confirmation modal state
  const [deleteConfirm, setDeleteConfirm] = useState<{
    isOpen: boolean;
    type: 'video' | 'folder';
    id: number;
    name: string;
    subtitle?: string;
    isDeleting: boolean;
  }>({ isOpen: false, type: 'video', id: 0, name: '', isDeleting: false });

  // Form states
  const [newBarcode, setNewBarcode] = useState('');
  const [newPartName, setNewPartName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newPlant, setNewPlant] = useState<'KIIC' | 'GIIC'>('KIIC');

  const [editBarcode, setEditBarcode] = useState('');
  const [editPartName, setEditPartName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editPlant, setEditPlant] = useState<'KIIC' | 'GIIC'>('KIIC');

  // Plant filter tab: 'ALL' | 'KIIC' | 'GIIC' (auto-detected via GPS when not forced)
  const [selectedPlantTab, setSelectedPlantTab] = useState<'ALL' | 'KIIC' | 'GIIC'>(forcedPlant || 'ALL');
  const [gpsPlant, setGpsPlant] = useState<PlantCode>(forcedPlant || 'KIIC');
  const [gpsPlantNote, setGpsPlantNote] = useState<string>('');

  // Media upload state (supports both videos and photos)
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  // Per-photo display duration (key = file.name + '_' + file.size)
  const [photoDurations, setPhotoDurations] = useState<Record<string, number>>({});
  const [isUploading, setIsUploading] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  // Inline duration edit
  const [editingDuration, setEditingDuration] = useState<{ id: number; duration: number } | null>(null);
  const [isSavingDuration, setIsSavingDuration] = useState(false);

  // Drag & drop media ordering state
  const [draggedItemIndex, setDraggedItemIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [isReordering, setIsReordering] = useState(false);

  // Upload modal drag & drop ordering state
  const [draggedFileIndex, setDraggedFileIndex] = useState<number | null>(null);
  const [dragOverFileIndex, setDragOverFileIndex] = useState<number | null>(null);

  // Feedback states
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const fetchFolders = async () => {
    setIsLoading(true);
    try {
      const res = await apiRequest<{ success: boolean; folders: BarcodeFolder[] }>('/videos/folders');
      if (res.success) {
        setFolders(res.folders);
        if (selectedFolder) {
          const updated = res.folders.find(f => f.id === selectedFolder.id);
          if (updated) setSelectedFolder(updated);
        }
      }
    } catch (err: unknown) {
      setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Failed to load barcode folders.');
    } finally {
      setIsLoading(false);
    }
  };

  const fetchFolderVideos = async (folderId: number) => {
    try {
      const res = await apiRequest<{ success: boolean; videos: FolderVideo[] }>(`/videos/folders/${folderId}`);
      if (res.success) {
        setFolderVideos(res.videos);
      }
    } catch (err: unknown) {
      setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Failed to load folder media.');
    }
  };

  useEffect(() => {
    fetchFolders();
  }, []);

  useEffect(() => {
    if (forcedPlant) {
      setSelectedPlantTab(forcedPlant);
      setGpsPlant(forcedPlant);
      setNewPlant(forcedPlant);
      setGpsPlantNote(`Mode Plant ${forcedPlant} (${forcedPlant === 'KIIC' ? 'Karawang' : 'Cikarang'})`);
      return;
    }
    let alive = true;
    void detectAutoPlantFromGps(user?.plant).then((res) => {
      if (!alive) return;
      setGpsPlant(res.plant);
      setNewPlant(res.plant);
      setSelectedPlantTab(res.plant);
      setGpsPlantNote(res.message);
    });
    return () => {
      alive = false;
    };
  }, [forcedPlant, user?.plant]);

  const handleSelectFolder = (folder: BarcodeFolder) => {
    setSelectedFolder(folder);
    fetchFolderVideos(folder.id);
    setErrorMsg('');
    setSuccessMsg('');
  };

  // Step 1: Enter barcode folder name first (with validation)
  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const cleanBarcode = newBarcode.trim();
    if (!cleanBarcode) {
      setErrorMsg('Barcode folder name is required.');
      return;
    }

    if (new RegExp('[/\\\\:*?"<>|]').test(cleanBarcode)) {
      setErrorMsg('Barcode name cannot contain invalid characters (/ \\ : * ? " < > |).');
      return;
    }

    try {
      const res = await apiRequest<{ success: boolean; message: string; folder: BarcodeFolder }>('/videos/folders', {
        method: 'POST',
        body: JSON.stringify({
          barcode: cleanBarcode,
          part_name: newPartName.trim(),
          description: newDescription.trim(),
          plant: newPlant,
        }),
      });

      if (res.success) {
        setSuccessMsg(res.message);
        setIsCreateFolderModalOpen(false);
        setNewBarcode('');
        setNewPartName('');
        setNewDescription('');
        setNewPlant(forcedPlant || gpsPlant);
        await fetchFolders();
        handleSelectFolder(res.folder);
      }
    } catch (err: unknown) {
      setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Failed to create barcode folder.');
    }
  };

  // Edit folder info
  const handleEditFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFolder) return;
    setErrorMsg('');

    try {
      const res = await apiRequest<{ success: boolean; message: string; folder: BarcodeFolder }>(
        `/videos/folders/${selectedFolder.id}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            barcode: editBarcode.trim(),
            part_name: editPartName.trim(),
            description: editDescription.trim(),
            plant: editPlant,
          }),
        }
      );

      if (res.success) {
        setSuccessMsg(res.message);
        setIsEditFolderModalOpen(false);
        await fetchFolders();
        handleSelectFolder(res.folder);
      }
    } catch (err: unknown) {
      setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Failed to update barcode folder.');
    }
  };

  // Helper to validate video file types
  const isVideoFile = (file: File): boolean => {
    const allowedExts = ['.mp4', '.webm', '.mov', '.mkv', '.avi', '.ogg'];
    const name = file.name.toLowerCase();
    const hasExt = allowedExts.some((ext) => name.endsWith(ext));
    return file.type.startsWith('video/') || hasExt;
  };

  // Helper to validate image file types
  const isImageFile = (file: File): boolean => {
    const allowedExts = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'];
    const name = file.name.toLowerCase();
    const hasExt = allowedExts.some((ext) => name.endsWith(ext));
    return file.type.startsWith('image/') || hasExt;
  };

  const isMediaFile = (file: File): boolean => isVideoFile(file) || isImageFile(file);

  const getFileKey = (file: File) => `${file.name}_${file.size}`;

  // Helper to recursively extract files from Drag & Drop entries
  const scanEntry = async (entry: FileSystemEntry): Promise<File[]> => {
    if (entry.isFile) {
      return new Promise((resolve) => {
        (entry as FileSystemFileEntry).file(
          (file: File) => {
            if (isMediaFile(file)) resolve([file]);
            else resolve([]);
          },
          () => resolve([])
        );
      });
    } else if (entry.isDirectory) {
      const dirReader = (entry as FileSystemDirectoryEntry).createReader();
      const readAllEntries = async (): Promise<FileSystemEntry[]> => {
        const entries: FileSystemEntry[] = [];
        let batch: FileSystemEntry[] = await new Promise((resolve) => {
          dirReader.readEntries(resolve, () => resolve([]));
        });
        while (batch.length > 0) {
          entries.push(...batch);
          batch = await new Promise((resolve) => {
            dirReader.readEntries(resolve, () => resolve([]));
          });
        }
        return entries;
      };

      const entries = await readAllEntries();
      const subResults = await Promise.all(entries.map(scanEntry));
      return subResults.flat();
    }
    return [];
  };

  const handleFileSelection = (fileList: FileList | null) => {
    if (!fileList) return;
    const filtered = Array.from(fileList).filter(isMediaFile);
    if (filtered.length === 0) {
      setErrorMsg('No supported media files found in your selection. Accepted: MP4, WebM, MOV, MKV (video) or JPG, PNG, WebP, GIF (photo).');
      return;
    }
    setSelectedFiles((prev) => {
      const existing = new Set(prev.map(getFileKey));
      const newOnes = filtered.filter((f) => !existing.has(getFileKey(f)));
      // Initialize default duration 10s for each new photo
      const newDurations: Record<string, number> = {};
      for (const f of newOnes) {
        if (isImageFile(f)) {
          newDurations[getFileKey(f)] = 10;
        }
      }
      if (Object.keys(newDurations).length > 0) {
        setPhotoDurations(prev => ({ ...prev, ...newDurations }));
      }
      return [...prev, ...newOnes];
    });
    setErrorMsg('');
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);

    const items = e.dataTransfer.items;
    if (items && items.length > 0) {
      const collectedFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const entry = typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null;
        if (entry) {
          const files = await scanEntry(entry);
          collectedFiles.push(...files);
        } else {
          const file = item.getAsFile();
          if (file && isMediaFile(file)) {
            collectedFiles.push(file);
          }
        }
      }

      if (collectedFiles.length === 0) {
        setErrorMsg('No supported media files found in the dropped item(s). Accepted: MP4, WebM, MOV, MKV or JPG, PNG, WebP, GIF.');
        return;
      }

      setSelectedFiles((prev) => {
        const existing = new Set(prev.map(getFileKey));
        const newOnes = collectedFiles.filter((f) => !existing.has(getFileKey(f)));
        // Initialize default duration 10s for each new photo
        const newDurations: Record<string, number> = {};
        for (const f of newOnes) {
          if (isImageFile(f)) {
            newDurations[getFileKey(f)] = 10;
          }
        }
        if (Object.keys(newDurations).length > 0) {
          setPhotoDurations(prev => ({ ...prev, ...newDurations }));
        }
        return [...prev, ...newOnes];
      });
      setErrorMsg('');
    } else if (e.dataTransfer.files) {
      handleFileSelection(e.dataTransfer.files);
    }
  };

  const handleRemoveSelectedFile = (index: number) => {
    setSelectedFiles((prev) => {
      const removed = prev[index];
      const key = getFileKey(removed);
      setPhotoDurations(d => {
        const copy = { ...d };
        delete copy[key];
        return copy;
      });
      return prev.filter((_, i) => i !== index);
    });
  };

  const handleSetPhotoDuration = (fileKey: string, duration: number) => {
    setPhotoDurations(prev => ({ ...prev, [fileKey]: Math.max(1, duration) }));
  };

  // Upload media files (videos and/or photos)
  const handleUploadMedia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFolder || selectedFiles.length === 0) {
      setErrorMsg('Please select at least one media file to upload.');
      return;
    }

    setIsUploading(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const formData = new FormData();
      formData.append('barcode', selectedFolder.barcode);
      
      // Build durations map for photos: { originalName -> duration }
      const durationsMap: Record<string, number> = {};
      for (const file of selectedFiles) {
        formData.append('media', file);
        if (isImageFile(file)) {
          const key = getFileKey(file);
          durationsMap[file.name] = photoDurations[key] || 10;
        }
      }
      formData.append('durations', JSON.stringify(durationsMap));

      const res = await apiRequest<{ success: boolean; message: string }>(
        `/videos/folders/${selectedFolder.id}/upload`,
        {
          method: 'POST',
          body: formData,
        }
      );

      if (res.success) {
        setSuccessMsg(res.message);
        setIsUploadModalOpen(false);
        setSelectedFiles([]);
        setPhotoDurations({});
        await fetchFolderVideos(selectedFolder.id);
        await fetchFolders();
      }
    } catch (err: unknown) {
      setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Failed to upload media files.');
    } finally {
      setIsUploading(false);
    }
  };

  // Inline edit duration for existing photo
  const handleSaveDuration = async (itemId: number, duration: number) => {
    setIsSavingDuration(true);
    try {
      const res = await apiRequest<{ success: boolean; message: string }>(
        `/videos/videos/${itemId}/duration`,
        {
          method: 'PATCH',
          body: JSON.stringify({ display_duration_seconds: duration }),
        }
      );
      if (res.success) {
        setSuccessMsg(res.message);
        setEditingDuration(null);
        if (selectedFolder) await fetchFolderVideos(selectedFolder.id);
      }
    } catch (err: unknown) {
      setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Failed to update duration.');
    } finally {
      setIsSavingDuration(false);
    }
  };

  // Drag & drop / reordering media in folder
  const handleSaveReorder = async (newVideos: FolderVideo[]) => {
    if (!selectedFolder) return;
    setIsReordering(true);
    try {
      const order = newVideos.map(v => v.id);
      const res = await apiRequest<{ success: boolean; message: string }>(
        `/videos/folders/${selectedFolder.id}/reorder`,
        {
          method: 'PUT',
          body: JSON.stringify({ order }),
        }
      );
      if (res.success) {
        setSuccessMsg('Media playback sequence updated successfully.');
      }
    } catch (err: unknown) {
      setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Failed to update media sequence.');
      if (selectedFolder) await fetchFolderVideos(selectedFolder.id);
    } finally {
      setIsReordering(false);
    }
  };

  const handleMoveMedia = async (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= folderVideos.length || fromIndex === toIndex) return;
    const updated = [...folderVideos];
    const [moved] = updated.splice(fromIndex, 1);
    updated.splice(toIndex, 0, moved);
    setFolderVideos(updated);
    await handleSaveReorder(updated);
  };

  const handleMediaDragStart = (e: React.DragEvent, index: number) => {
    setDraggedItemIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
  };

  const handleMediaDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverIndex !== index) {
      setDragOverIndex(index);
    }
  };

  const handleMediaDrop = async (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    if (draggedItemIndex === null || draggedItemIndex === targetIndex) {
      setDraggedItemIndex(null);
      setDragOverIndex(null);
      return;
    }
    const fromIndex = draggedItemIndex;
    setDraggedItemIndex(null);
    setDragOverIndex(null);
    await handleMoveMedia(fromIndex, targetIndex);
  };

  const handleMediaDragEnd = () => {
    setDraggedItemIndex(null);
    setDragOverIndex(null);
  };

  // Reorder files in upload modal
  const handleMoveSelectedFile = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= selectedFiles.length || fromIndex === toIndex) return;
    const updated = [...selectedFiles];
    const [moved] = updated.splice(fromIndex, 1);
    updated.splice(toIndex, 0, moved);
    setSelectedFiles(updated);
  };

  const handleFileDragStart = (e: React.DragEvent, index: number) => {
    setDraggedFileIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
  };

  const handleFileDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverFileIndex !== index) {
      setDragOverFileIndex(index);
    }
  };

  const handleFileDrop = (e: React.DragEvent, targetIndex: number) => {
    e.preventDefault();
    if (draggedFileIndex === null || draggedFileIndex === targetIndex) {
      setDraggedFileIndex(null);
      setDragOverFileIndex(null);
      return;
    }
    const fromIndex = draggedFileIndex;
    setDraggedFileIndex(null);
    setDragOverFileIndex(null);
    handleMoveSelectedFile(fromIndex, targetIndex);
  };

  const handleFileDragEnd = () => {
    setDraggedFileIndex(null);
    setDragOverFileIndex(null);
  };

  // Open delete confirmation modal
  const openDeleteConfirm = (type: 'video' | 'folder', id: number, name: string, subtitle?: string) => {
    if (!canManageVideos) {
      setErrorMsg('Only administrators can perform deletions. Please contact an administrator.');
      return;
    }
    setDeleteConfirm({ isOpen: true, type, id, name, subtitle, isDeleting: false });
  };

  // Execute the actual delete after modal confirmation
  const executeDelete = async () => {
    setDeleteConfirm(prev => ({ ...prev, isDeleting: true }));
    try {
      if (deleteConfirm.type === 'folder') {
        const res = await apiRequest<{ success: boolean; message: string }>(`/videos/folders/${deleteConfirm.id}`, {
          method: 'DELETE',
        });
        if (res.success) {
          setSuccessMsg(res.message);
          if (selectedFolder?.id === deleteConfirm.id) {
            setSelectedFolder(null);
            setFolderVideos([]);
          }
          await fetchFolders();
        }
      } else {
        const res = await apiRequest<{ success: boolean; message: string }>(`/videos/videos/${deleteConfirm.id}`, {
          method: 'DELETE',
        });
        if (res.success) {
          setSuccessMsg(res.message);
          if (selectedFolder) {
            await fetchFolderVideos(selectedFolder.id);
            await fetchFolders();
          }
        }
      }
    } catch (err: unknown) {
      setErrorMsg((err instanceof Error ? err.message : String(err)) || 'Failed to delete.');
    } finally {
      setDeleteConfirm({ isOpen: false, type: 'video', id: 0, name: '', isDeleting: false });
    }
  };

  const filteredFolders = folders.filter((f) => {
    const matchesPlant = selectedPlantTab === 'ALL' || (f.plant || 'KIIC') === selectedPlantTab;
    const matchesSearch =
      f.barcode.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (f.part_name && f.part_name.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesPlant && matchesSearch;
  });

  const videoCount = selectedFiles.filter(isVideoFile).length;
  const photoCount = selectedFiles.filter(isImageFile).length;

  return (
    <div className="px-3.5 sm:px-6 py-4 sm:py-6 space-y-5 max-w-7xl mx-auto">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
            Folder &amp; Media SOP{forcedPlant ? ` · ${forcedPlant}` : ''}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Video &amp; foto SOP tersusun dalam folder berdasarkan nomor part / barcode ({gpsPlantNote || 'KIIC / GIIC'}).
          </p>
        </div>

        <button
          onClick={() => {
            setErrorMsg('');
            setSuccessMsg('');
            setNewPlant(forcedPlant || (selectedPlantTab === 'GIIC' ? 'GIIC' : selectedPlantTab === 'KIIC' ? 'KIIC' : gpsPlant));
            setIsCreateFolderModalOpen(true);
          }}
          className="px-3.5 py-2 bg-teal-600 hover:bg-teal-500 text-white rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 shrink-0"
        >
          <FolderPlus className="w-4 h-4" />
          <span>Buat Folder Barcode</span>
        </button>
      </div>

      {/* Global Alerts */}
      {errorMsg && (
        <div className="p-3.5 bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-xl text-xs flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-3.5 bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 rounded-xl text-xs flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Main Layout: Folder Directory Left & Selected Folder Content Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Folders List (5 cols) */}
        <div className="lg:col-span-5 space-y-4">
          <div className="p-5 rounded-2xl bg-[#0f172a] border border-slate-800 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Folder className="w-4 h-4 text-teal-400" />
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Barcode Folders ({folders.length})
                </h2>
              </div>
              <button
                onClick={fetchFolders}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
                title="Refresh Folders"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {/* Plant Filter Tabs (hidden when locked to subnav plant) */}
            {!forcedPlant && (
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-900/80 rounded-xl border border-slate-800">
              <button
                type="button"
                onClick={() => setSelectedPlantTab('ALL')}
                className={`py-1.5 px-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                  selectedPlantTab === 'ALL'
                    ? 'bg-slate-700 text-white shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <span>All</span>
                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-800 text-slate-300">
                  {folders.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedPlantTab('KIIC')}
                className={`py-1.5 px-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                  selectedPlantTab === 'KIIC'
                    ? 'bg-teal-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-teal-300'
                }`}
              >
                <span>KIIC</span>
                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-teal-950 text-teal-300 border border-teal-800">
                  {folders.filter(f => (f.plant || 'KIIC') === 'KIIC').length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedPlantTab('GIIC')}
                className={`py-1.5 px-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                  selectedPlantTab === 'GIIC'
                    ? 'bg-purple-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-purple-300'
                }`}
              >
                <span>GIIC</span>
                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-purple-950 text-purple-300 border border-purple-800">
                  {folders.filter(f => f.plant === 'GIIC').length}
                </span>
              </button>
            </div>
            )}

            {/* Search Input */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-3" />
              <input
                type="text"
                placeholder="Search barcode or part name..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-4 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-teal-500"
              />
            </div>

            {/* Folders Scroll List */}
            <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
              {isLoading && filteredFolders.length === 0 ? (
                <div role="status" aria-busy="true" className="space-y-2.5 py-1">
                  <span className="sr-only">Memuat daftar folder video SOP...</span>
                  {Array.from({ length: 5 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 flex items-center gap-3"
                    >
                      <Skeleton className="w-9 h-9 rounded-xl shrink-0" />
                      <div className="flex-1 space-y-2">
                        <Skeleton className="h-3.5 w-32 rounded" />
                        <Skeleton className="h-2.5 w-44 max-w-full rounded" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : filteredFolders.length > 0 ? (
                filteredFolders.map((f) => {
                  const isSelected = selectedFolder?.id === f.id;
                  return (
                    <div
                      key={f.id}
                      onClick={() => handleSelectFolder(f)}
                      className={`p-3.5 rounded-xl border transition cursor-pointer flex items-center justify-between gap-3 ${
                        isSelected
                          ? 'bg-teal-950/50 border-teal-500/60 shadow-md'
                          : 'bg-slate-900/60 border-slate-800 hover:bg-slate-800/50 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-3 overflow-hidden">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            isSelected
                              ? 'bg-teal-500 text-slate-950 font-bold'
                              : 'bg-slate-800 text-teal-400 border border-slate-700'
                          }`}
                        >
                          <Folder className="w-4 h-4" />
                        </div>
                        <div className="truncate">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-white truncate">
                              {f.barcode}
                            </span>
                            <span className={`text-[9px] px-1.5 py-0.2 rounded font-bold uppercase tracking-wider ${
                              f.plant === 'GIIC'
                                ? 'bg-purple-950/80 text-purple-300 border border-purple-800'
                                : 'bg-teal-950/80 text-teal-300 border border-teal-800'
                            }`}>
                              {f.plant || 'KIIC'}
                            </span>
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-800 text-teal-300 font-mono font-semibold border border-slate-700 shrink-0">
                              {f.videos_count} {f.videos_count === 1 ? 'File' : 'Files'}
                            </span>
                          </div>
                          {f.part_name && (
                            <p className="text-[11px] text-slate-400 truncate mt-0.5">
                              {f.part_name}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <span className="text-[10px] text-slate-500 font-mono block">
                            {formatBytes(f.total_size_bytes)}
                          </span>
                        </div>
                        {canManageVideos && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openDeleteConfirm('folder', f.id, `Folder: ${f.barcode}`, f.part_name ? `Part: ${f.part_name}` : undefined);
                            }}
                            className="p-1.5 text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition"
                            title="Delete Folder & All Media"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="p-8 text-center text-xs text-slate-500">
                  {folders.length === 0
                    ? 'No barcode folders yet. Click "Create New Barcode Folder" above.'
                    : 'No folders match your search query.'}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Folder Detail & Media CRUD (7 cols) */}
        <div className="lg:col-span-7 space-y-4">
          {selectedFolder ? (
            <div className="space-y-4">
              {/* Folder Details Banner */}
              <div className="p-5 rounded-2xl bg-[#0f172a] border border-slate-800 shadow-xl space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3.5">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-teal-500/20 text-teal-400 border border-teal-500/30 flex items-center justify-center font-bold">
                      <Folder className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-mono font-extrabold px-2 py-0.5 rounded bg-teal-950 text-teal-300 border border-teal-800">
                          {selectedFolder.barcode}
                        </span>
                        <span className={`text-[10px] px-2 py-0.5 rounded font-bold uppercase tracking-wider ${
                          selectedFolder.plant === 'GIIC'
                            ? 'bg-purple-950 text-purple-300 border border-purple-800'
                            : 'bg-teal-950 text-teal-300 border border-teal-800'
                        }`}>
                          Plant {selectedFolder.plant || 'KIIC'}
                        </span>
                        <span className="text-xs text-slate-400 font-medium">
                          Disk Directory: <code className="text-slate-300">uploads/{selectedFolder.plant || 'KIIC'}/{selectedFolder.barcode}/</code>
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-white mt-1">
                        {selectedFolder.part_name || 'No part name specified'}
                      </h3>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        setEditBarcode(selectedFolder.barcode);
                        setEditPartName(selectedFolder.part_name || '');
                        setEditDescription(selectedFolder.description || '');
                        setEditPlant((selectedFolder.plant as 'KIIC' | 'GIIC') || 'KIIC');
                        setIsEditFolderModalOpen(true);
                      }}
                      className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl text-xs font-medium border border-slate-700 transition"
                      title="Edit Folder Details"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    {canManageVideos && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          openDeleteConfirm('folder', selectedFolder.id, `Folder: ${selectedFolder.barcode}`, selectedFolder.part_name ? `Component: ${selectedFolder.part_name}` : undefined);
                        }}
                        className="p-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 rounded-xl text-xs font-medium border border-rose-500/30 transition"
                        title="Delete Folder & All Media (Admin Only)"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {selectedFolder.description && (
                  <p className="text-xs text-slate-300 leading-relaxed bg-slate-900/60 p-3 rounded-xl border border-slate-800/80">
                    {selectedFolder.description}
                  </p>
                )}

                {/* Upload Action Button */}
                <div className="flex items-center justify-between pt-1">
                  <div className="text-xs text-slate-400 flex items-center gap-2">
                    <HardDrive className="w-3.5 h-3.5 text-teal-400" />
                    <span>Total Storage: <strong>{formatBytes(selectedFolder.total_size_bytes)}</strong></span>
                  </div>

                  <button
                    onClick={() => {
                      setSelectedFiles([]);
                      setPhotoDurations({});
                      setIsUploadModalOpen(true);
                    }}
                    className="px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-lg shadow-teal-950"
                  >
                    <UploadCloud className="w-4 h-4" />
                    <span>Upload Videos / Photos</span>
                  </button>
                </div>
              </div>

              {/* Media in Folder */}
              <div className="p-5 rounded-2xl bg-[#0f172a] border border-slate-800 shadow-xl space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                    <FileVideo className="w-4 h-4 text-teal-400" />
                    Media in Folder ({folderVideos.length})
                  </h3>
                  <div className="flex items-center gap-3 text-[11px]">
                    <span className="flex items-center gap-1 text-teal-400">
                      <FileVideo className="w-3 h-3" /> {folderVideos.filter(v => v.media_type === 'video').length} Videos
                    </span>
                    <span className="flex items-center gap-1 text-violet-400">
                      <ImageIcon className="w-3 h-3" /> {folderVideos.filter(v => v.media_type === 'image').length} Photos
                    </span>
                  </div>
                </div>

                {/* Playback order hint */}
                {folderVideos.length > 0 && (
                  <div className="p-2.5 bg-teal-950/40 border border-teal-800/40 rounded-xl text-[11px] text-teal-300/90 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <RefreshCw className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                      <span>
                        Playback sequence (#1 &rarr; #{folderVideos.length}): {canManageVideos ? 'Drag & drop or use arrows to change sequence.' : 'Media plays in this numbered order.'} Photos display for set duration, then videos play.
                      </span>
                    </div>
                    {isReordering && (
                      <span className="flex items-center gap-1.5 text-teal-400 text-[10px] font-semibold shrink-0">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving order...
                      </span>
                    )}
                  </div>
                )}

                {folderVideos.length > 0 ? (
                  <div className="space-y-2.5">
                    {folderVideos.map((vid, idx) => {
                      const isDragged = draggedItemIndex === idx;
                      const isOver = dragOverIndex === idx && !isDragged;

                      return (
                        <div
                          key={vid.id}
                          draggable={canManageVideos && editingDuration?.id !== vid.id}
                          onDragStart={(e) => handleMediaDragStart(e, idx)}
                          onDragOver={(e) => handleMediaDragOver(e, idx)}
                          onDragEnd={handleMediaDragEnd}
                          onDrop={(e) => handleMediaDrop(e, idx)}
                          className={`p-3.5 rounded-xl border transition-all duration-150 flex items-center justify-between gap-3 group relative select-none ${
                            isDragged
                              ? 'opacity-30 border-dashed border-teal-500 bg-teal-950/20 scale-[0.99]'
                              : isOver
                              ? 'border-teal-400 bg-teal-950/40 ring-2 ring-teal-500/50 shadow-lg shadow-teal-500/10'
                              : 'bg-slate-900/80 border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-3 overflow-hidden">
                            {/* Drag handle & sequence number badge */}
                            <div className="flex items-center gap-1.5 shrink-0">
                              {canManageVideos && (
                                <div
                                  className="text-slate-500 group-hover:text-slate-300 cursor-grab active:cursor-grabbing p-1 -ml-1 rounded hover:bg-slate-800 transition"
                                  title="Drag to rearrange playback order"
                                >
                                  <GripVertical className="w-4 h-4" />
                                </div>
                              )}
                              <div
                                className="w-6 h-6 rounded-md bg-slate-800 border border-slate-700/80 flex items-center justify-center text-[10px] font-bold font-mono text-slate-400 shrink-0"
                                title={`Position #${idx + 1} in playback sequence`}
                              >
                                #{idx + 1}
                              </div>
                            </div>

                            <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 border ${
                              vid.media_type === 'image'
                                ? 'bg-violet-500/10 text-violet-400 border-violet-500/20'
                                : 'bg-teal-500/10 text-teal-400 border-teal-500/20'
                            }`}>
                              {vid.media_type === 'image' ? <ImageIcon className="w-4 h-4" /> : <FileVideo className="w-4 h-4" />}
                            </div>
                            <div className="truncate">
                              <div className="flex items-center gap-2">
                                <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold uppercase ${
                                  vid.media_type === 'image'
                                    ? 'bg-violet-500/15 text-violet-300 border border-violet-500/30'
                                    : 'bg-teal-500/15 text-teal-300 border border-teal-500/30'
                                }`}>
                                  {vid.media_type === 'image' ? 'Photo' : 'Video'}
                                </span>
                                <h4 className="text-xs font-bold text-white truncate group-hover:text-teal-300 transition">
                                  {vid.original_name}
                                </h4>
                              </div>
                              <div className="flex items-center gap-3 text-[11px] text-slate-400 mt-0.5">
                                <span>Size: {formatBytes(vid.file_size)}</span>
                                {vid.media_type === 'image' && (
                                  <>
                                    <span>&bull;</span>
                                    {editingDuration?.id === vid.id ? (
                                      <span className="flex items-center gap-1.5">
                                        <Timer className="w-3 h-3 text-amber-400" />
                                        <input
                                          type="number"
                                          min={1}
                                          max={300}
                                          value={editingDuration.duration}
                                          onChange={(e) => setEditingDuration({ id: vid.id, duration: parseInt(e.target.value) || 1 })}
                                          className="w-16 px-1.5 py-0.5 bg-slate-800 border border-amber-500/50 rounded text-amber-300 text-[11px] font-mono outline-none"
                                          autoFocus
                                        />
                                        <span className="text-slate-500">sec</span>
                                        <button
                                          onClick={() => handleSaveDuration(vid.id, editingDuration.duration)}
                                          disabled={isSavingDuration}
                                          className="text-emerald-400 hover:text-emerald-300 text-[10px] font-bold transition"
                                        >
                                          {isSavingDuration ? '...' : 'Save'}
                                        </button>
                                        <button
                                          onClick={() => setEditingDuration(null)}
                                          className="text-slate-500 hover:text-slate-300"
                                        >
                                          <X className="w-3 h-3" />
                                        </button>
                                      </span>
                                    ) : (
                                      <button
                                        onClick={() => setEditingDuration({ id: vid.id, duration: vid.display_duration_seconds || 10 })}
                                        className="flex items-center gap-1 text-amber-400 hover:text-amber-300 transition"
                                        title="Click to edit display duration"
                                      >
                                        <Timer className="w-3 h-3" />
                                        <span>{vid.display_duration_seconds || 10}s display</span>
                                      </button>
                                    )}
                                  </>
                                )}
                                {vid.media_type === 'video' && (
                                  <>
                                    <span>&bull;</span>
                                    <span className="text-teal-400/70">Looping</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {/* Quick move Up / Down buttons for Admin */}
                            {canManageVideos && folderVideos.length > 1 && (
                              <div className="flex items-center gap-0.5 border-r border-slate-800 pr-2 mr-1">
                                <button
                                  type="button"
                                  disabled={idx === 0 || isReordering}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleMoveMedia(idx, idx - 1);
                                  }}
                                  className="p-1 text-slate-400 hover:text-teal-300 disabled:opacity-20 disabled:hover:text-slate-400 rounded hover:bg-slate-800 transition"
                                  title={`Move Up (#${idx})`}
                                >
                                  <ChevronUp className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === folderVideos.length - 1 || isReordering}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleMoveMedia(idx, idx + 1);
                                  }}
                                  className="p-1 text-slate-400 hover:text-teal-300 disabled:opacity-20 disabled:hover:text-slate-400 rounded hover:bg-slate-800 transition"
                                  title={`Move Down (#${idx + 2})`}
                                >
                                  <ChevronDown className="w-4 h-4" />
                                </button>
                              </div>
                            )}

                            {vid.media_type === 'image' ? (
                              <button
                                onClick={() => window.open(resolveApiUrl(vid.stream_url || `/api/videos/stream/${vid.id}`), '_blank')}
                                className="px-3 py-1.5 bg-violet-600 hover:bg-violet-500 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 shadow-sm"
                                title="View Photo"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>View</span>
                              </button>
                            ) : (
                              <button
                                onClick={() => {
                                  setActivePreviewVideo(vid);
                                  setIsPreviewOpen(true);
                                }}
                                className="px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 shadow-sm"
                                title="Instant Video Preview"
                              >
                                <Play className="w-3.5 h-3.5 fill-current" />
                                <span>Preview</span>
                              </button>
                            )}
                            {canManageVideos && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openDeleteConfirm('video', vid.id, `${vid.media_type === 'image' ? 'Photo' : 'Video'}: ${vid.original_name}`, `Size: ${formatBytes(vid.file_size)}`);
                                }}
                                className="p-1.5 text-slate-400 hover:text-rose-400 rounded-lg hover:bg-rose-500/10 transition"
                                title="Delete Media (Admin Only)"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p-10 rounded-xl bg-slate-900/40 border border-dashed border-slate-800 text-center space-y-3">
                    <FileVideo className="w-10 h-10 text-slate-400 dark:text-slate-500 mx-auto" />
                    <div>
                      <p className="text-xs font-semibold text-slate-300">No media in this folder yet</p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        Click "Upload Videos / Photos" above to add SOP inspection media.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="p-16 rounded-2xl bg-[#0f172a] border border-slate-800 shadow-xl text-center space-y-4 flex flex-col items-center justify-center min-h-[400px]">
              <div className="w-16 h-16 rounded-2xl bg-teal-500/10 border border-teal-500/20 text-teal-400 flex items-center justify-center">
                <Folder className="w-8 h-8" />
              </div>
              <div className="max-w-sm">
                <h3 className="text-base font-bold text-white">Select a Barcode Folder</h3>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  Select a folder from the left panel to view SOP media, upload new videos or photos, or update part details.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Modal 1: Create New Barcode Folder */}
      {isCreateFolderModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#0f172a] border border-slate-700 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-[#131d35]">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-teal-500/10 text-teal-400 rounded-xl border border-teal-500/20">
                  <FolderPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">Create New Barcode Folder</h3>
                  <p className="text-xs text-slate-400">A physical directory will be created using this barcode name</p>
                </div>
              </div>
              <button
                onClick={() => setIsCreateFolderModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateFolder} className="p-6 space-y-4">
              {errorMsg && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-xl text-xs flex items-center gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                  <span>{errorMsg}</span>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Plant Location *
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setNewPlant('KIIC')}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-2 ${
                      newPlant === 'KIIC'
                        ? 'bg-teal-600/30 border-teal-500 text-teal-300 shadow-md'
                        : 'bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-600'
                    }`}
                  >
                    <span>Plant KIIC</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewPlant('GIIC')}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-2 ${
                      newPlant === 'GIIC'
                        ? 'bg-purple-600/30 border-purple-500 text-purple-300 shadow-md'
                        : 'bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-600'
                    }`}
                  >
                    <span>Plant GIIC</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Barcode Name / Part Code (Required & Unique per Plant) *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="e.g. PART-9942-X"
                  value={newBarcode}
                  onChange={(e) => setNewBarcode(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:border-teal-500"
                />
                <span className="text-[11px] text-slate-500 mt-1 block">
                  This will be the storage directory name: <code>uploads/{newPlant}/{newBarcode || '...'}/</code>
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Part Name / Component (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Bumper Front Bracket RH"
                  value={newPartName}
                  onChange={(e) => setNewPartName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Quality Instructions / SOP Description
                </label>
                <textarea
                  rows={3}
                  placeholder="Visual inspection guidelines, weld spots, clearance gap checks..."
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500 resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCreateFolderModalOpen(false)}
                  className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold transition shadow-lg shadow-teal-900/40"
                >
                  Create Folder
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Edit Folder Details */}
      {isEditFolderModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#0f172a] border border-slate-700 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-[#131d35]">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-teal-500/10 text-teal-400 rounded-xl border border-teal-500/20">
                  <Edit3 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">Edit Folder Details</h3>
                  <p className="text-xs text-slate-400">Modify barcode code or component details</p>
                </div>
              </div>
              <button
                onClick={() => setIsEditFolderModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleEditFolder} className="p-6 space-y-4">
              {errorMsg && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-xl text-xs flex items-center gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                  <span>{errorMsg}</span>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Plant Location *
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setEditPlant('KIIC')}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-2 ${
                      editPlant === 'KIIC'
                        ? 'bg-teal-600/30 border-teal-500 text-teal-300 shadow-md'
                        : 'bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-600'
                    }`}
                  >
                    <span>Plant KIIC</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditPlant('GIIC')}
                    className={`py-2 px-3 rounded-xl border text-xs font-bold transition flex items-center justify-center gap-2 ${
                      editPlant === 'GIIC'
                        ? 'bg-purple-600/30 border-purple-500 text-purple-300 shadow-md'
                        : 'bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-600'
                    }`}
                  >
                    <span>Plant GIIC</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Barcode Folder Name *
                </label>
                <input
                  type="text"
                  required
                  value={editBarcode}
                  onChange={(e) => setEditBarcode(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:border-teal-500"
                />
                <span className="text-[11px] text-slate-500 mt-1 block">
                  Target storage directory: <code>uploads/{editPlant}/{editBarcode || '...'}/</code>
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Part / Component Name
                </label>
                <input
                  type="text"
                  value={editPartName}
                  onChange={(e) => setEditPartName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  SOP Description
                </label>
                <textarea
                  rows={3}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500 resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsEditFolderModalOpen(false)}
                  className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold transition"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 3: Upload Videos & Photos */}
      {isUploadModalOpen && selectedFolder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#0f172a] border border-slate-700 w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-[#131d35] shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-teal-500/10 text-teal-400 rounded-xl border border-teal-500/20">
                  <UploadCloud className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">Upload Videos & Photos</h3>
                  <p className="text-xs text-slate-400">
                    Folder: <strong className="text-teal-400 font-mono">{selectedFolder.barcode}</strong>
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsUploadModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleUploadMedia} className="p-6 space-y-4 overflow-y-auto flex-1">
              {errorMsg && (
                <div className="p-3 bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-xl text-xs flex items-center gap-2.5">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                  <span>{errorMsg}</span>
                </div>
              )}
              {/* Hidden file inputs */}
              <input
                type="file"
                ref={folderInputRef}
                /* @ts-expect-error webkitdirectory is a non-standard attribute */
                webkitdirectory=""
                directory=""
                multiple
                onChange={(e) => {
                  handleFileSelection(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <input
                type="file"
                ref={fileInputRef}
                multiple
                accept="video/mp4,video/webm,video/ogg,video/quicktime,video/x-matroska,.mp4,.webm,.mov,.mkv"
                onChange={(e) => {
                  handleFileSelection(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <input
                type="file"
                ref={photoInputRef}
                multiple
                accept="image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif"
                onChange={(e) => {
                  handleFileSelection(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
              />

              {/* Upload method buttons */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-300">
                  Select Files to Upload:
                </label>
                <div className="grid grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={() => folderInputRef.current?.click()}
                    className="p-3.5 rounded-xl border border-teal-500/40 bg-teal-950/30 hover:bg-teal-900/40 text-teal-300 transition flex flex-col items-center justify-center gap-1.5 text-center group"
                  >
                    <FolderDown className="w-6 h-6 text-teal-400 group-hover:scale-110 transition-transform" />
                    <span className="text-xs font-bold">Directory (Bulk)</span>
                    <span className="text-[10px] text-teal-400/70 leading-tight">
                      Auto-extracts videos & photos
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="p-3.5 rounded-xl border border-slate-700 bg-slate-900/60 hover:bg-slate-800 text-slate-300 hover:text-white transition flex flex-col items-center justify-center gap-1.5 text-center group"
                  >
                    <FileVideo className="w-6 h-6 text-slate-400 group-hover:text-teal-400 group-hover:scale-110 transition-transform" />
                    <span className="text-xs font-bold">Select Videos</span>
                    <span className="text-[10px] text-slate-400 leading-tight">
                      MP4, WebM, MOV, MKV
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    className="p-3.5 rounded-xl border border-violet-500/40 bg-violet-950/30 hover:bg-violet-900/40 text-violet-300 transition flex flex-col items-center justify-center gap-1.5 text-center group"
                  >
                    <ImageIcon className="w-6 h-6 text-violet-400 group-hover:scale-110 transition-transform" />
                    <span className="text-xs font-bold">Select Photos</span>
                    <span className="text-[10px] text-violet-400/70 leading-tight">
                      JPG, PNG, WebP, GIF
                    </span>
                  </button>
                </div>
              </div>

              {/* Drag and Drop Zone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingOver(true);
                }}
                onDragLeave={() => setIsDraggingOver(false)}
                onDrop={handleDrop}
                className={`p-6 rounded-2xl border-2 border-dashed transition text-center cursor-pointer ${
                  isDraggingOver
                    ? 'border-teal-400 bg-teal-950/40 scale-[1.01]'
                    : 'border-slate-700 hover:border-teal-500 bg-slate-900/50'
                }`}
              >
                <UploadCloud className={`w-8 h-8 mx-auto mb-2 ${isDraggingOver ? 'text-teal-300 animate-bounce' : 'text-slate-500'}`} />
                <p className="text-xs font-bold text-white">
                  Or Drag & Drop Folder / Files Here
                </p>
                <p className="text-[11px] text-slate-400 mt-1">
                  Supports videos (MP4, WebM, MOV, MKV) and photos (JPG, PNG, WebP, GIF)
                </p>
              </div>

              {/* Selected file summary list with photo duration inputs */}
              {selectedFiles.length > 0 && (
                <div className="p-3 bg-slate-900 rounded-xl border border-slate-800 space-y-2">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
                    <span className="text-[11px] font-bold text-teal-400 flex items-center gap-1.5">
                      <FileCheck className="w-3.5 h-3.5" />
                      {selectedFiles.length} files ready ({videoCount} video{videoCount !== 1 ? 's' : ''}, {photoCount} photo{photoCount !== 1 ? 's' : ''})
                      &nbsp;— {formatBytes(selectedFiles.reduce((acc, f) => acc + f.size, 0))}
                    </span>
                    <button
                      type="button"
                      onClick={() => { setSelectedFiles([]); setPhotoDurations({}); }}
                      className="text-[10px] text-rose-400 hover:underline font-semibold"
                    >
                      Clear All
                    </button>
                  </div>

                  {/* Photos header reminder */}
                  {photoCount > 0 && (
                    <div className="flex items-center gap-1.5 py-1.5 px-2 bg-violet-950/40 border border-violet-500/20 rounded-lg text-[11px] text-violet-300">
                      <Timer className="w-3 h-3 text-violet-400 shrink-0" />
                      <span>Set how long each photo should display before moving to the next item</span>
                    </div>
                  )}

                  <div className="space-y-1 max-h-52 overflow-y-auto pr-1">
                    {selectedFiles.map((file, idx) => {
                      const isPhoto = isImageFile(file);
                      const key = getFileKey(file);
                      const isDragged = draggedFileIndex === idx;
                      const isOver = dragOverFileIndex === idx && !isDragged;

                      return (
                        <div
                          key={idx}
                          draggable
                          onDragStart={(e) => handleFileDragStart(e, idx)}
                          onDragOver={(e) => handleFileDragOver(e, idx)}
                          onDragEnd={handleFileDragEnd}
                          onDrop={(e) => handleFileDrop(e, idx)}
                          className={`text-xs flex items-center justify-between gap-2 p-2 rounded-lg transition-all select-none ${
                            isDragged
                              ? 'opacity-30 border border-dashed border-teal-500'
                              : isOver
                              ? 'bg-teal-950/40 border border-teal-500/50 ring-1 ring-teal-500/30'
                              : isPhoto
                              ? 'bg-violet-950/20 border border-violet-800/30 hover:bg-violet-950/30'
                              : 'hover:bg-slate-800/40 border border-transparent'
                          }`}
                        >
                          <div className="flex items-center gap-2 overflow-hidden">
                            <div className="text-slate-500 hover:text-slate-300 cursor-grab active:cursor-grabbing p-0.5 rounded shrink-0" title="Drag to reorder">
                              <GripVertical className="w-3.5 h-3.5" />
                            </div>
                            <span className="w-5 h-5 rounded bg-slate-800 border border-slate-700/80 flex items-center justify-center text-[10px] font-mono text-slate-400 font-bold shrink-0">
                              {idx + 1}
                            </span>
                            {isPhoto
                              ? <ImageIcon className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                              : <FileVideo className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                            }
                            <span className="text-slate-300 truncate">{file.name}</span>
                            <span className="font-mono text-[11px] text-slate-500 shrink-0">{formatBytes(file.size)}</span>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {selectedFiles.length > 1 && (
                              <div className="flex items-center gap-0.5">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => handleMoveSelectedFile(idx, idx - 1)}
                                  className="text-slate-500 hover:text-teal-300 disabled:opacity-20 p-0.5 rounded transition"
                                  title="Move Up"
                                >
                                  <ChevronUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === selectedFiles.length - 1}
                                  onClick={() => handleMoveSelectedFile(idx, idx + 1)}
                                  className="text-slate-500 hover:text-teal-300 disabled:opacity-20 p-0.5 rounded transition"
                                  title="Move Down"
                                >
                                  <ChevronDown className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                            {isPhoto && (
                              <div className="flex items-center gap-1 text-violet-300">
                                <Timer className="w-3 h-3 text-violet-400" />
                                <input
                                  type="number"
                                  min={1}
                                  max={300}
                                  value={photoDurations[key] ?? 10}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    const num = parseInt(val, 10);
                                    handleSetPhotoDuration(key, isNaN(num) ? 10 : num);
                                  }}
                                  onBlur={() => {
                                    const current = photoDurations[key];
                                    if (!current || current < 1) handleSetPhotoDuration(key, 10);
                                  }}
                                  className="w-16 px-2 py-1 bg-slate-900 border border-violet-500/40 rounded text-violet-300 text-xs font-mono outline-none focus:border-violet-400 text-center"
                                  title="Display duration in seconds"
                                />
                                <span className="text-[10px] text-slate-500">sec</span>
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => handleRemoveSelectedFile(idx)}
                              className="text-slate-500 hover:text-rose-400 p-0.5"
                              title="Remove this file"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsUploadModalOpen(false);
                    setSelectedFiles([]);
                    setPhotoDurations({});
                  }}
                  disabled={isUploading}
                  className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isUploading || selectedFiles.length === 0}
                  className="px-5 py-2.5 bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-lg shadow-teal-900/40"
                >
                  {isUploading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Uploading...</span>
                    </>
                  ) : (
                    <>
                      <UploadCloud className="w-4 h-4" />
                      <span>Upload {selectedFiles.length} {selectedFiles.length === 1 ? 'File' : 'Files'}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Video Modal Previewer */}
      <VideoModal
        video={activePreviewVideo}
        isOpen={isPreviewOpen}
        onClose={() => {
          setIsPreviewOpen(false);
          setActivePreviewVideo(null);
        }}
      />

      {/* Centralized Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={deleteConfirm.isOpen}
        title={deleteConfirm.type === 'folder' ? 'Confirm Barcode Folder Deletion' : 'Confirm Media Deletion'}
        itemName={deleteConfirm.name}
        itemSubtitle={deleteConfirm.subtitle}
        description={
          deleteConfirm.type === 'folder'
            ? 'Are you sure you want to delete this barcode folder and all inspection media files contained inside?'
            : 'Are you sure you want to delete this media file from the system?'
        }
        warningText={
          deleteConfirm.type === 'folder'
            ? 'This action is permanent. All physical video/photo files in the server folder will be permanently deleted.'
            : 'This file will be permanently removed from the server and will not play during barcode scans.'
        }
        confirmText={deleteConfirm.type === 'folder' ? 'Yes, Delete Folder & All Media' : 'Yes, Delete File'}
        variant="danger"
        isLoading={deleteConfirm.isDeleting}
        onClose={() => setDeleteConfirm({ isOpen: false, type: 'video', id: 0, name: '', isDeleting: false })}
        onConfirm={executeDelete}
      />
    </div>
  );
};
