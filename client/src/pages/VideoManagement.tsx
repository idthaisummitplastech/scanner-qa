import React, { useState, useEffect, useRef } from 'react';
import { apiRequest, formatBytes } from '../utils/api';
import { BarcodeFolder, FolderVideo } from '../types';
import { useAuth } from '../context/AuthContext';
import { VideoModal } from '../components/VideoModal';
import { ConfirmModal } from '../components/ConfirmModal';
import { 
  FolderPlus, 
  UploadCloud, 
  Folder, 
  FileVideo, 
  Play, 
  Trash2, 
  Edit3, 
  X, 
  Plus, 
  RefreshCw, 
  AlertCircle, 
  CheckCircle2, 
  Search,
  HardDrive,
  Clock,
  Loader2,
  FolderDown,
  FileCheck,
  ShieldAlert
} from 'lucide-react';

export const VideoManagement: React.FC = () => {
  const { isAdmin } = useAuth();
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
  const [editBarcode, setEditBarcode] = useState('');
  const [editPartName, setEditPartName] = useState('');
  const [editDescription, setEditDescription] = useState('');

  // Video upload state (supports bulk folder selection)
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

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
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal memuat daftar folder barcode.');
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
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal memuat video folder.');
    }
  };

  useEffect(() => {
    fetchFolders();
  }, []);

  const handleSelectFolder = (folder: BarcodeFolder) => {
    setSelectedFolder(folder);
    fetchFolderVideos(folder.id);
    setErrorMsg('');
    setSuccessMsg('');
  };

  // Step 1: Masukkan nama folder barcode dahulu (dengan validasi)
  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const cleanBarcode = newBarcode.trim();
    if (!cleanBarcode) {
      setErrorMsg('Nama barcode folder wajib diisi.');
      return;
    }

    if (/[\/\\:\*\?"<>\|]/.test(cleanBarcode)) {
      setErrorMsg('Nama barcode tidak boleh mengandung karakter terlarang (/ \\ : * ? " < > |).');
      return;
    }

    try {
      const res = await apiRequest<{ success: boolean; message: string; folder: BarcodeFolder }>('/videos/folders', {
        method: 'POST',
        body: JSON.stringify({
          barcode: cleanBarcode,
          part_name: newPartName.trim(),
          description: newDescription.trim(),
        }),
      });

      if (res.success) {
        setSuccessMsg(res.message);
        setIsCreateFolderModalOpen(false);
        setNewBarcode('');
        setNewPartName('');
        setNewDescription('');
        await fetchFolders();
        handleSelectFolder(res.folder);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal membuat folder barcode.');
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
          }),
        }
      );

      if (res.success) {
        setSuccessMsg(res.message);
        setIsEditFolderModalOpen(false);
        await fetchFolders();
        handleSelectFolder(res.folder);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal memperbarui folder barcode.');
    }
  };

  // Helper to validate video file types
  const isVideoFile = (file: File): boolean => {
    const allowedExts = ['.mp4', '.webm', '.mov', '.mkv', '.avi', '.ogg'];
    const name = file.name.toLowerCase();
    const hasExt = allowedExts.some((ext) => name.endsWith(ext));
    return file.type.startsWith('video/') || hasExt;
  };

  // Helper to recursively extract files from Drag & Drop entries
  const scanEntry = async (entry: any): Promise<File[]> => {
    if (entry.isFile) {
      return new Promise((resolve) => {
        entry.file(
          (file: File) => {
            if (isVideoFile(file)) resolve([file]);
            else resolve([]);
          },
          () => resolve([])
        );
      });
    } else if (entry.isDirectory) {
      const dirReader = entry.createReader();
      const readAllEntries = async (): Promise<any[]> => {
        const entries: any[] = [];
        let batch: any[] = await new Promise((resolve) => {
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
    const filtered = Array.from(fileList).filter(isVideoFile);
    if (filtered.length === 0) {
      setErrorMsg('Tidak ditemukan file video (.mp4, .webm, .mov, .mkv) pada pilihan Anda.');
      return;
    }
    setSelectedFiles((prev) => {
      const existing = new Set(prev.map((f) => `${f.name}_${f.size}`));
      const newOnes = filtered.filter((f) => !existing.has(`${f.name}_${f.size}`));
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
        if ((item as any).webkitGetAsEntry) {
          const entry = (item as any).webkitGetAsEntry();
          if (entry) {
            const files = await scanEntry(entry);
            collectedFiles.push(...files);
          }
        } else {
          const file = item.getAsFile();
          if (file && isVideoFile(file)) {
            collectedFiles.push(file);
          }
        }
      }

      if (collectedFiles.length === 0) {
        setErrorMsg('Tidak ditemukan file video (.mp4, .webm, .mov, .mkv) di dalam folder/file yang ditarik.');
        return;
      }

      setSelectedFiles((prev) => {
        const existing = new Set(prev.map((f) => `${f.name}_${f.size}`));
        const newOnes = collectedFiles.filter((f) => !existing.has(`${f.name}_${f.size}`));
        return [...prev, ...newOnes];
      });
      setErrorMsg('');
    } else if (e.dataTransfer.files) {
      handleFileSelection(e.dataTransfer.files);
    }
  };

  const handleRemoveSelectedFile = (index: number) => {
    setSelectedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  // Step 2: Masukkan video-videonya (tanpa batasan jumlah video, mendukung 1 folder bulk)
  const handleUploadVideos = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFolder || selectedFiles.length === 0) {
      setErrorMsg('Pilih minimal satu file video untuk diunggah.');
      return;
    }

    setIsUploading(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      const formData = new FormData();
      formData.append('barcode', selectedFolder.barcode);
      for (const file of selectedFiles) {
        formData.append('videos', file);
      }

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
        await fetchFolderVideos(selectedFolder.id);
        await fetchFolders();
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal mengunggah video.');
    } finally {
      setIsUploading(false);
    }
  };

  // Open delete confirmation modal
  const openDeleteConfirm = (type: 'video' | 'folder', id: number, name: string, subtitle?: string) => {
    if (!isAdmin) {
      setErrorMsg('Hanya admin yang dapat menghapus. Hubungi administrator.');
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
    } catch (err: any) {
      setErrorMsg(err.message || 'Gagal menghapus.');
    } finally {
      setDeleteConfirm({ isOpen: false, type: 'video', id: 0, name: '', isDeleting: false });
    }
  };

  const filteredFolders = folders.filter(
    (f) =>
      f.barcode.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (f.part_name && f.part_name.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Top Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-white tracking-tight">
            Manajemen Folder & Video Inspeksi SOP
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Video disimpan di server ke dalam folder yang diberi nama sesuai barcode produk. 
            Mendukung upload tanpa batasan jumlah file dan pratinjau streaming instan.
          </p>
        </div>

        <button
          onClick={() => {
            setErrorMsg('');
            setSuccessMsg('');
            setIsCreateFolderModalOpen(true);
          }}
          className="px-4 py-2.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-lg shadow-teal-900/40"
        >
          <FolderPlus className="w-4 h-4" />
          <span>Buat Folder Barcode Baru</span>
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
                  Daftar Folder Barcode ({folders.length})
                </h2>
              </div>
              <button
                onClick={fetchFolders}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
                title="Refresh Folder"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-3" />
              <input
                type="text"
                placeholder="Cari barcode atau nama part..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-4 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-teal-500"
              />
            </div>

            {/* Folders Scroll List */}
            <div className="space-y-2 max-h-[600px] overflow-y-auto pr-1">
              {filteredFolders.length > 0 ? (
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
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-800 text-teal-300 font-mono font-semibold border border-slate-700 shrink-0">
                              {f.videos_count} Video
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
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openDeleteConfirm('folder', f.id, `Folder: ${f.barcode}`, f.part_name ? `Part: ${f.part_name}` : undefined);
                            }}
                            className="p-1.5 text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition"
                            title="Hapus Folder & Seluruh Video"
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
                    ? 'Belum ada folder barcode. Klik tombol "Buat Folder Barcode Baru" di atas.'
                    : 'Tidak ada folder yang cocok dengan pencarian.'}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: Folder Detail & Videos CRUD (7 cols) */}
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
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono font-extrabold px-2 py-0.5 rounded bg-teal-950 text-teal-300 border border-teal-800">
                          {selectedFolder.barcode}
                        </span>
                        <span className="text-xs text-slate-400 font-medium">
                          Folder Disk: <code className="text-slate-300">uploads/{selectedFolder.barcode}/</code>
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-white mt-1">
                        {selectedFolder.part_name || 'Tidak ada nama part'}
                      </h3>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        setEditBarcode(selectedFolder.barcode);
                        setEditPartName(selectedFolder.part_name || '');
                        setEditDescription(selectedFolder.description || '');
                        setIsEditFolderModalOpen(true);
                      }}
                      className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl text-xs font-medium border border-slate-700 transition"
                      title="Edit Informasi Folder"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    {isAdmin && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          openDeleteConfirm('folder', selectedFolder.id, `Folder: ${selectedFolder.barcode}`, selectedFolder.part_name ? `Komponen: ${selectedFolder.part_name}` : undefined);
                        }}
                        className="p-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 rounded-xl text-xs font-medium border border-rose-500/30 transition"
                        title="Hapus Seluruh Folder & Video (Admin Only)"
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
                    <span>Total Ukuran: <strong>{formatBytes(selectedFolder.total_size_bytes)}</strong></span>
                  </div>

                  <button
                    onClick={() => {
                      setSelectedFiles([]);
                      setIsUploadModalOpen(true);
                    }}
                    className="px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-lg shadow-teal-950"
                  >
                    <UploadCloud className="w-4 h-4" />
                    <span>Upload Video ke Folder Ini</span>
                  </button>
                </div>
              </div>

              {/* Videos in Folder */}
              <div className="p-5 rounded-2xl bg-[#0f172a] border border-slate-800 shadow-xl space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                    <FileVideo className="w-4 h-4 text-teal-400" />
                    File Video Dalam Folder ({folderVideos.length})
                  </h3>
                  <span className="text-[11px] text-teal-400 font-medium">
                    Preview tanpa perlu mengunduh file
                  </span>
                </div>

                {folderVideos.length > 0 ? (
                  <div className="space-y-2.5">
                    {folderVideos.map((vid, idx) => (
                      <div
                        key={vid.id}
                        className="p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 hover:border-slate-700 transition flex items-center justify-between gap-3 group"
                      >
                        <div className="flex items-center gap-3 overflow-hidden">
                          <div className="w-8 h-8 rounded-lg bg-teal-500/10 text-teal-400 border border-teal-500/20 flex items-center justify-center font-bold text-xs shrink-0">
                            {idx + 1}
                          </div>
                          <div className="truncate">
                            <h4 className="text-xs font-bold text-white truncate group-hover:text-teal-300 transition">
                              {vid.original_name}
                            </h4>
                            <div className="flex items-center gap-3 text-[11px] text-slate-400 mt-0.5">
                              <span>Ukuran: {formatBytes(vid.file_size)}</span>
                              <span>&bull;</span>
                              <span>Format: {vid.mime_type}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            onClick={() => {
                              setActivePreviewVideo(vid);
                              setIsPreviewOpen(true);
                            }}
                            className="px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white rounded-lg text-xs font-bold transition flex items-center gap-1.5 shadow-sm"
                            title="Pratinjau Video Instan"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            <span>Preview</span>
                          </button>
                          {isAdmin && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                openDeleteConfirm('video', vid.id, `Video: ${vid.original_name}`, `Ukuran: ${formatBytes(vid.file_size)}`);
                              }}
                              className="p-1.5 text-slate-400 hover:text-rose-400 rounded-lg hover:bg-rose-500/10 transition"
                              title="Hapus Video (Admin Only)"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-10 rounded-xl bg-slate-900/40 border border-dashed border-slate-800 text-center space-y-3">
                    <FileVideo className="w-10 h-10 text-slate-600 mx-auto" />
                    <div>
                      <p className="text-xs font-semibold text-slate-300">Belum ada video di folder ini</p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        Klik tombol "Upload Video ke Folder Ini" di atas untuk menambahkan video instruksi SOP.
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
                <h3 className="text-base font-bold text-white">Pilih Folder Barcode</h3>
                <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                  Pilih salah satu folder di panel sebelah kiri untuk melihat daftar video SOP, mengunggah video baru, atau memperbarui informasi part.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Modal 1: Buat Folder Barcode Baru */}
      {isCreateFolderModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#0f172a] border border-slate-700 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-[#131d35]">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-teal-500/10 text-teal-400 rounded-xl border border-teal-500/20">
                  <FolderPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">Buat Folder Barcode Baru</h3>
                  <p className="text-xs text-slate-400">Folder fisik akan dibuat dengan nama barcode ini</p>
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
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Nama Barcode / Kode Part (Wajib & Unik) *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="Misal: PART-9942-X"
                  value={newBarcode}
                  onChange={(e) => setNewBarcode(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:border-teal-500"
                />
                <span className="text-[11px] text-slate-500 mt-1 block">
                  Nama ini akan menjadi nama folder penyimpanan: <code>uploads/{newBarcode || '...'}/</code>
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Nama Komponen / Part Name (Opsional)
                </label>
                <input
                  type="text"
                  placeholder="Misal: Bumper Front Bracket RH"
                  value={newPartName}
                  onChange={(e) => setNewPartName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white text-sm focus:outline-none focus:border-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Instruksi Kualitas / Deskripsi SOP
                </label>
                <textarea
                  rows={3}
                  placeholder="Petunjuk inspeksi visual titik pengelasan dan celah gap..."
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
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold transition shadow-lg shadow-teal-900/40"
                >
                  Buat Folder
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Edit Folder Info */}
      {isEditFolderModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#0f172a] border border-slate-700 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-[#131d35]">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-teal-500/10 text-teal-400 rounded-xl border border-teal-500/20">
                  <Edit3 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">Edit Informasi Folder</h3>
                  <p className="text-xs text-slate-400">Ubah kode barcode atau rincian komponen</p>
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
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Nama Barcode Folder *
                </label>
                <input
                  type="text"
                  required
                  value={editBarcode}
                  onChange={(e) => setEditBarcode(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-white font-mono text-sm focus:outline-none focus:border-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Nama Komponen / Part Name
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
                  Deskripsi SOP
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
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold transition"
                >
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 3: Upload Video (Tanpa batas jumlah file) */}
      {isUploadModalOpen && selectedFolder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="bg-[#0f172a] border border-slate-700 w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 bg-[#131d35]">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-teal-500/10 text-teal-400 rounded-xl border border-teal-500/20">
                  <UploadCloud className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-base">Unggah Video ke Folder</h3>
                  <p className="text-xs text-slate-400">
                    Folder Barcode: <strong className="text-teal-400 font-mono">{selectedFolder.barcode}</strong>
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

            <form onSubmit={handleUploadVideos} className="p-6 space-y-4">
              {/* Hidden file & folder inputs */}
              <input
                type="file"
                ref={folderInputRef}
                /* @ts-ignore */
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

              {/* Upload Selection Option Buttons */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-300">
                  Metode Pemilihan Video:
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => folderInputRef.current?.click()}
                    className="p-3.5 rounded-xl border border-teal-500/40 bg-teal-950/30 hover:bg-teal-900/40 text-teal-300 transition flex flex-col items-center justify-center gap-1.5 text-center group"
                  >
                    <FolderDown className="w-6 h-6 text-teal-400 group-hover:scale-110 transition-transform" />
                    <span className="text-xs font-bold">Pilih 1 Folder Bulk</span>
                    <span className="text-[10px] text-teal-400/70 leading-tight">
                      Otomatis ambil semua video di dalam folder
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="p-3.5 rounded-xl border border-slate-700 bg-slate-900/60 hover:bg-slate-800 text-slate-300 hover:text-white transition flex flex-col items-center justify-center gap-1.5 text-center group"
                  >
                    <FileVideo className="w-6 h-6 text-slate-400 group-hover:text-teal-400 group-hover:scale-110 transition-transform" />
                    <span className="text-xs font-bold">Pilih File Bebas</span>
                    <span className="text-[10px] text-slate-400 leading-tight">
                      Pilih beberapa file video individual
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
                  Atau Tarik & Lepaskan 1 Folder / File ke Sini
                </p>
                <p className="text-[11px] text-slate-400 mt-1">
                  Mendukung tarikan seluruh folder dari File Explorer Windows. Format: MP4, WebM, MOV, MKV
                </p>
              </div>

              {/* Selected file summary list */}
              {selectedFiles.length > 0 && (
                <div className="p-3 bg-slate-900 rounded-xl border border-slate-800 space-y-2">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
                    <span className="text-[11px] font-bold text-teal-400 flex items-center gap-1.5">
                      <FileCheck className="w-3.5 h-3.5" />
                      {selectedFiles.length} file video siap diunggah ({formatBytes(selectedFiles.reduce((acc, f) => acc + f.size, 0))}):
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedFiles([])}
                      className="text-[10px] text-rose-400 hover:underline font-semibold"
                    >
                      Hapus Semua
                    </button>
                  </div>
                  <div className="space-y-1 max-h-40 overflow-y-auto pr-1">
                    {selectedFiles.map((file, idx) => (
                      <div key={idx} className="text-xs text-slate-300 flex items-center justify-between gap-2 p-1 rounded hover:bg-slate-800/40">
                        <span className="truncate pr-2">{idx + 1}. {file.name}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono text-[11px] text-slate-500">{formatBytes(file.size)}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveSelectedFile(idx)}
                            className="text-slate-500 hover:text-rose-400 p-0.5"
                            title="Hapus file ini"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsUploadModalOpen(false);
                    setSelectedFiles([]);
                  }}
                  disabled={isUploading}
                  className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isUploading || selectedFiles.length === 0}
                  className="px-5 py-2.5 bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-lg shadow-teal-900/40"
                >
                  {isUploading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Mengunggah Video...</span>
                    </>
                  ) : (
                    <>
                      <UploadCloud className="w-4 h-4" />
                      <span>Mulai Unggah ({selectedFiles.length} Video)</span>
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

      {/* Modal Konfirmasi Hapus Terpusat */}
      <ConfirmModal
        isOpen={deleteConfirm.isOpen}
        title={deleteConfirm.type === 'folder' ? 'Konfirmasi Hapus Folder Barcode' : 'Konfirmasi Hapus Video SOP'}
        itemName={deleteConfirm.name}
        itemSubtitle={deleteConfirm.subtitle}
        description={
          deleteConfirm.type === 'folder'
            ? 'Apakah Anda yakin ingin menghapus folder barcode ini beserta seluruh file video inspeksi di dalamnya?'
            : 'Apakah Anda yakin ingin menghapus file video instruksi ini dari folder sistem?'
        }
        warningText={
          deleteConfirm.type === 'folder'
            ? 'Tindakan ini permanen. Seluruh file video fisik pada folder server akan dihapus secara tuntas.'
            : 'File video akan dihapus permanen dari server dan tidak akan dapat diputar saat pemindaian barcode.'
        }
        confirmText={deleteConfirm.type === 'folder' ? 'Ya, Hapus Folder & Video' : 'Ya, Hapus Video'}
        variant="danger"
        isLoading={deleteConfirm.isDeleting}
        onClose={() => setDeleteConfirm({ isOpen: false, type: 'video', id: 0, name: '', isDeleting: false })}
        onConfirm={executeDelete}
      />
    </div>
  );
};
