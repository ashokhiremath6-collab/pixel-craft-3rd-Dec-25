import { useState, useRef, useEffect, lazy, Suspense } from "react";
import { sortProjectsForDropdown } from "@/lib/projectSort";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { AssetPicker, type SelectedAsset } from "@/components/AssetPicker";
import { RecentBadge } from "@/components/RecentBadge";
import { AccessDenied } from "@/components/AccessDenied";
import { ElevationArtworkRender } from "@/components/ElevationArtworkRender";
import { renderWorkspaceApi } from "@/lib/renderWorkspaceApi";
import type { RenderDocumentDetail, RenderRevision } from "@shared/renderWorkspace";
import type { Project, Moodboard } from "@shared/schema";
import { 
  Upload, 
  Wand2, 
  Download, 
  Save, 
  Image as ImageIcon, 
  Sparkles,
  Loader2,
  RefreshCw,
  ExternalLink,
  ShieldAlert,
  Maximize2,
  FolderOpen,
  Check,
  Plus,
  X,
  Palette,
  Search,
  Camera,
  ImagePlus,
  Grid3X3,
  Settings2,
  Edit3,
  Paintbrush,
  Trash2,
  Sofa,
  TreeDeciduous,
  Sun,
  Eraser,
  RotateCcw,
  ScanEye,
  ChevronDown,
  Layers3,
  History
} from "lucide-react";

const SceneWorkspace = lazy(() => import("@/components/render-workspace/SceneWorkspace").then(module => ({ default: module.SceneWorkspace })));

interface ReferenceItem {
  id: string;
  name: string;
  category: string;
  subcategory: string;
  vendorBrand?: string;
  description?: string;
  aiPromptHints?: string;
  placementInstruction: string;
  imageData?: string;
  imageMimeType?: string;
  imagePath?: string;
}

interface CatalogueItem {
  id: string;
  mainCategory: string;
  subcategory: string;
  vendorBrand: string | null;
  description: string | null;
  filePath: string | null;
  aiImagePath: string | null;
  aiPromptHints: string | null;
}

interface RenderStyle {
  id: string;
  name: string;
  prompt: string;
}

interface GeneratedRender {
  imageData: string;
  mimeType: string;
  styleId: string;
  styleName: string;
}

interface ReferencePhoto {
  id: string;
  file: File;
  previewUrl: string;
  type: 'existing_space';
  description: string;
}

export default function AIRendersPage() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const leftPanelRef = useRef<HTMLDivElement>(null);
  
  const [activeTab, setActiveTab] = useState<string>("image");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedStyle, setSelectedStyle] = useState<string>("");
  const [customPrompt, setCustomPrompt] = useState("");
  const [textDescription, setTextDescription] = useState("");
  const [selectedProject, setSelectedProject] = useState<string>("");
  const [selectedRoomType, setSelectedRoomType] = useState<string>("");
  const [customRenderName, setCustomRenderName] = useState<string>("");
  const [generatedRender, setGeneratedRender] = useState<GeneratedRender | null>(null);
  const [currentAcceptedRender, setCurrentAcceptedRender] = useState<GeneratedRender | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [showFullSize, setShowFullSize] = useState(false);
  const [showSavedRendersDialog, setShowSavedRendersDialog] = useState(false);
  const [renderPickerMode, setRenderPickerMode] = useState<'source' | 'refPhoto'>('source');
  const [selectedSavedRenderUrl, setSelectedSavedRenderUrl] = useState<string | null>(null);
  const [sceneWorkspaceOpen, setSceneWorkspaceOpen] = useState(false);
  const [conceptDocumentId, setConceptDocumentId] = useState<string | null>(null);
  const [conceptWorkspaceProject, setConceptWorkspaceProject] = useState<string | null>(null);
  const [conceptCandidate, setConceptCandidate] = useState<RenderRevision | null>(null);
  const [conceptAccepted, setConceptAccepted] = useState(false);
  const [conceptBusy, setConceptBusy] = useState(false);
  const [conceptError, setConceptError] = useState("");
  
  const [showCatalogueBrowser, setShowCatalogueBrowser] = useState(false);
  const [referenceItems, setReferenceItems] = useState<ReferenceItem[]>([]);
  const [catalogueSearch, setCatalogueSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  
  const [referencePhotos, setReferencePhotos] = useState<ReferencePhoto[]>([]);
  
  const [showAssetPicker, setShowAssetPicker] = useState(false);
  const [showAssetPickerForMaterials, setShowAssetPickerForMaterials] = useState(false);
  const [showAssetPickerForSourceImage, setShowAssetPickerForSourceImage] = useState(false);
  
  const [showGrid, setShowGrid] = useState(false);
  const [gridSize, setGridSize] = useState(50);
  const [gridOpacity, setGridOpacity] = useState(0.3);
  const [showGridSettings, setShowGridSettings] = useState(false);
  const [selectedGridCell, setSelectedGridCell] = useState<{ col: number; row: number } | null>(null);
  const [gridInteractive, setGridInteractive] = useState(false);
  const gridContainerRef = useRef<HTMLDivElement>(null);
  
  
  const [generationStartTime, setGenerationStartTime] = useState<number | null>(null);
  const [elapsedTime, setElapsedTime] = useState(0);
  const [leftPanelCollapsed, setLeftPanelCollapsed] = useState(false);
  const [refMaterialsOpen, setRefMaterialsOpen] = useState(false);
  const [refPhotosOpen, setRefPhotosOpen] = useState(false);
  
  // Retry state for 503 errors
  const [retryCountdown, setRetryCountdown] = useState<number>(0);
  const [retryAttempts, setRetryAttempts] = useState<number>(0);
  const MAX_AUTO_RETRIES = 3;
  const [lastFormData, setLastFormData] = useState<{ file: File | null; style: string; prompt: string } | null>(null);
  const retryIntervalRef = useRef<NodeJS.Timeout | null>(null);
  
  const abortControllerRef = useRef<AbortController | null>(null);
  
  const cancelGeneration = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setGenerationStartTime(null);
    setElapsedTime(0);
    toast({
      title: "Generation Cancelled",
      description: "Your image is still selected - click Generate to try again."
    });
  };

  // Flag to track if auto-retry should trigger
  const [shouldAutoRetry, setShouldAutoRetry] = useState(false);
  
  // Start auto-retry countdown (30 seconds), stops after MAX_AUTO_RETRIES attempts
  const startRetryCountdown = (formData: { file: File | null; style: string; prompt: string }) => {
    setLastFormData(formData);

    setRetryAttempts(prev => {
      const next = prev + 1;
      // If we've hit the limit, just show the panel without starting a new countdown
      if (next > MAX_AUTO_RETRIES) {
        setRetryCountdown(-1); // sentinel: "stopped, manual retry only"
        setShouldAutoRetry(false);
        return next;
      }

      setRetryCountdown(30);
      setShouldAutoRetry(false);

      if (retryIntervalRef.current) {
        clearInterval(retryIntervalRef.current);
      }

      retryIntervalRef.current = setInterval(() => {
        setRetryCountdown(prev2 => {
          if (prev2 <= 1) {
            if (retryIntervalRef.current) {
              clearInterval(retryIntervalRef.current);
              retryIntervalRef.current = null;
            }
            setShouldAutoRetry(true);
            return 0;
          }
          return prev2 - 1;
        });
      }, 1000);

      return next;
    });
  };

  // Cancel retry countdown — resets everything
  const cancelRetryCountdown = () => {
    if (retryIntervalRef.current) {
      clearInterval(retryIntervalRef.current);
      retryIntervalRef.current = null;
    }
    setRetryCountdown(0);
    setRetryAttempts(0);
    setLastFormData(null);
    setShouldAutoRetry(false);
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (retryIntervalRef.current) {
        clearInterval(retryIntervalRef.current);
      }
    };
  }, []);

  // Load render brief transferred from Design Intelligence chat
  useEffect(() => {
    const raw = sessionStorage.getItem("designBrief");
    if (!raw) return;
    try {
      const brief = JSON.parse(raw) as { styleId: string; description: string; customPrompt?: string };
      sessionStorage.removeItem("designBrief");
      if (brief.styleId) setSelectedStyle(brief.styleId);
      if (brief.description) setTextDescription(brief.description);
      if (brief.customPrompt) setCustomPrompt(brief.customPrompt);
      setActiveTab("description");
      toast({
        title: "Brief loaded from Design Intelligence",
        description: "Style and description pre-filled. Add a source image or generate from description.",
      });
    } catch {
      sessionStorage.removeItem("designBrief");
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Helper function to convert column index to letter (0=A, 1=B, etc.)
  const columnToLetter = (col: number): string => {
    let result = '';
    let n = col;
    while (n >= 0) {
      result = String.fromCharCode(65 + (n % 26)) + result;
      n = Math.floor(n / 26) - 1;
    }
    return result;
  };
  
  // Get grid cell coordinate label (e.g., "A1", "B3")
  const getCellLabel = (col: number, row: number): string => {
    return `${columnToLetter(col)}${row + 1}`;
  };
  
  // Calculate grid dimensions based on container size
  const getGridDimensions = () => {
    if (!gridContainerRef.current) return { cols: 0, rows: 0 };
    const width = gridContainerRef.current.offsetWidth;
    const height = gridContainerRef.current.offsetHeight;
    return {
      cols: Math.ceil(width / gridSize),
      rows: Math.ceil(height / gridSize)
    };
  };
  
  const photorealMutation = useMutation({
    mutationFn: async () => {
      if (!generatedRender) throw new Error("No render to convert");

      const base64Response = await fetch(`data:${generatedRender.mimeType};base64,${generatedRender.imageData}`);
      const blob = await base64Response.blob();
      const file = new File([blob], 'render-for-photoreal.png', { type: generatedRender.mimeType });

      const compressedBlob = await compressImageOnClient(file);
      const compressedFile = new File([compressedBlob], 'compressed.jpg', { type: 'image/jpeg' });

      const formData = new FormData();
      formData.append('image', compressedFile);

      const response = await fetch('/api/ai-renders/photoreal', {
        method: 'POST',
        body: formData,
        credentials: 'include',
      });

      if (!response.ok) {
        const contentType = response.headers.get('content-type');
        if (contentType && contentType.includes('application/json')) {
          const error = await response.json();
          throw new Error(error.error || 'Failed to convert to photorealistic');
        }
        throw new Error(`Server error (${response.status}). Please try again.`);
      }

      return response.json();
    },
    onSuccess: async (data: any) => {
      const nextRender = {
        imageData: data.imageData,
        mimeType: data.mimeType,
        styleId: "photorealistic",
        styleName: "Photorealistic"
      };
      let source: File | null = null;
      if (generatedRender) {
        const blob = await (await fetch(`data:${generatedRender.mimeType};base64,${generatedRender.imageData}`)).blob();
        source = new File([blob], `photoreal-source.${generatedRender.mimeType.includes("png") ? "png" : "jpg"}`, { type: generatedRender.mimeType });
      } else source = selectedFile;
      await stageRenderCandidate(nextRender, source, customPrompt);
      toast({
        title: "Photoreal candidate staged",
        description: "Review this saved candidate, then accept it to replace the current render."
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Conversion Failed",
        description: error.message,
        variant: "destructive"
      });
    }
  });


  const { data: user, isLoading: userLoading, isError: userError, refetch: refetchUser } = useQuery<{ id?: string; role: string }>({
    queryKey: ['/api/auth/user'],
  });

  const { data: styles = [] } = useQuery<RenderStyle[]>({
    queryKey: ['/api/ai-renders/styles'],
  });

  const { data: projects = [] } = useQuery<Project[]>({
    queryKey: ['/api/projects'],
  });

  const { data: savedRenders = [] } = useQuery<Moodboard[]>({
    queryKey: ['/api/moodboards', { assetType: 'render' }],
    queryFn: async () => {
      const response = await fetch('/api/moodboards/by-type/render', { credentials: 'include' });
      if (!response.ok) throw new Error('Failed to fetch saved renders');
      return response.json();
    },
    staleTime: 30000,
    refetchOnWindowFocus: true,
    refetchOnMount: true,
  });

  const { data: catalogueItems = [] } = useQuery<CatalogueItem[]>({
    queryKey: ['/api/ai-renders/catalogue-references', selectedCategory, catalogueSearch],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (selectedCategory && selectedCategory !== 'all') {
        params.append('mainCategory', selectedCategory);
      }
      if (catalogueSearch) {
        params.append('search', catalogueSearch);
      }
      const response = await fetch(`/api/ai-renders/catalogue-references?${params.toString()}`, { credentials: 'include' });
      if (!response.ok) throw new Error('Failed to fetch catalogue items');
      return response.json();
    },
    enabled: showCatalogueBrowser,
  });

  const { data: catalogueCategoryData = [] } = useQuery<{ category: string; imageCount: number }[]>({
    queryKey: ['/api/catalogue/categories-with-image-counts'],
    enabled: showCatalogueBrowser,
  });

  const { data: conceptDocuments = [], refetch: refetchConceptDocuments } = useQuery({
    queryKey: ["render-workspaces", selectedProject, "concept"],
    queryFn: () => renderWorkspaceApi.list(selectedProject, "concept"),
    enabled: !!selectedProject,
  });
  const { data: activeConceptDetail, refetch: refetchActiveConcept } = useQuery({
    queryKey: ["render-workspace-detail", conceptDocumentId],
    queryFn: () => renderWorkspaceApi.detail(conceptDocumentId!),
    enabled: !!conceptDocumentId,
  });

  const isDesignerOrAdmin = user?.role === 'admin' || user?.role === 'designer';

  const getPreviewUrl = (render: Moodboard) => {
    if (render.filePath?.startsWith('/objects/')) {
      return render.filePath;
    }
    return `/uploads/${render.filePath}`;
  };

  const stageRenderCandidate = async (render: GeneratedRender, originalSource?: File | null, prompt?: string) => {
    if (!selectedProject) {
      setConceptError("Choose an available project before generating a saved concept.");
      toast({ title: "Project required", description: "Select a project before generating a render.", variant: "destructive" });
      return;
    }
    setConceptBusy(true); setConceptError(""); setConceptCandidate(null); setConceptAccepted(false);
    setGeneratedRender(currentAcceptedRender);
    try {
      let docId = conceptWorkspaceProject === selectedProject ? conceptDocumentId : null;
      let latest: RenderDocumentDetail;
      if (docId) {
        latest = await renderWorkspaceApi.detail(docId);
        for (const pending of latest.revisions.filter(item => item.status === "candidate")) await renderWorkspaceApi.discard(docId, pending.id);
        latest = await renderWorkspaceApi.detail(docId);
      } else {
        const doc = await renderWorkspaceApi.create(selectedProject, `${render.styleName} concepts`, "concept");
        docId = doc.id;
        latest = await renderWorkspaceApi.detail(doc.id);
      }
      let sourceFileId: string | undefined;
      if (originalSource) sourceFileId = (await renderWorkspaceApi.upload(docId, originalSource, "image")).id;
      const outputBlob = await (await fetch(`data:${render.mimeType};base64,${render.imageData}`)).blob();
      const outputFile = new File([outputBlob], `concept-${render.styleId}.${render.mimeType.includes("png") ? "png" : "jpg"}`, { type: render.mimeType || "image/jpeg" });
      const uploaded = await renderWorkspaceApi.upload(docId, outputFile, "image");
      latest = await renderWorkspaceApi.detail(docId);
      const revision = await renderWorkspaceApi.candidate(docId, {
        version: 1, mode: "concept", imageFileId: uploaded.id, sourceFileId,
        styleId: render.styleId, styleName: render.styleName, prompt: prompt?.slice(0, 10000),
      }, "Generated concept", latest.lockVersion, latest.headId);
      setConceptDocumentId(docId); setConceptWorkspaceProject(selectedProject); setConceptCandidate(revision); setGeneratedRender(render);
      void refetchConceptDocuments();
      void refetchActiveConcept();
      toast({ title: "Candidate staged", description: "Review this candidate, then explicitly accept it to make it current." });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Could not save the generated candidate.";
      setConceptError(message);
      toast({ title: "Candidate save failed", description: message, variant: "destructive" });
    } finally { setConceptBusy(false); }
  };

  const acceptConceptCandidate = async () => {
    if (!conceptDocumentId || !conceptCandidate) return;
    setConceptBusy(true); setConceptError("");
    try {
      const latest = await renderWorkspaceApi.detail(conceptDocumentId);
      await renderWorkspaceApi.accept(conceptDocumentId, conceptCandidate.id, latest.lockVersion);
      if (generatedRender) setCurrentAcceptedRender(generatedRender);
      setConceptCandidate(null); setConceptAccepted(true);
      void refetchActiveConcept();
      await refetchConceptDocuments();
      toast({ title: "Concept accepted", description: "The accepted result is saved in its project workspace." });
    } catch (cause) { setConceptError(cause instanceof Error ? cause.message : "Could not accept candidate."); }
    finally { setConceptBusy(false); }
  };

  const discardConceptCandidate = async () => {
    if (!conceptDocumentId || !conceptCandidate) return;
    setConceptBusy(true); setConceptError("");
    try {
      await renderWorkspaceApi.discard(conceptDocumentId, conceptCandidate.id);
      setConceptCandidate(null); setGeneratedRender(currentAcceptedRender); setConceptDocumentId(null);
      await refetchConceptDocuments();
    } catch (cause) { setConceptError(cause instanceof Error ? cause.message : "Could not discard candidate."); }
    finally { setConceptBusy(false); }
  };

  const reopenConceptDocument = async (id: string) => {
    setConceptBusy(true); setConceptError("");
    try {
      const loaded: RenderDocumentDetail = await renderWorkspaceApi.detail(id);
      const revision = loaded.revisions.find(item => item.id === loaded.headId) || [...loaded.revisions].reverse().find(item => item.status === "candidate");
      if (!revision) throw new Error("This workspace has no accepted concept.");
      const conceptManifest = revision.manifest;
      if (conceptManifest.mode !== "concept") throw new Error("This workspace has no accepted concept.");
      const image = loaded.files.find(item => item.id === conceptManifest.imageFileId);
      if (!image) throw new Error("The saved concept image is missing.");
      const response = await fetch(image.url, { credentials: "include" });
      if (!response.ok) throw new Error("Could not load accepted concept image.");
      const blob = await response.blob();
      const imageData = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(",")[1]); reader.onerror = () => reject(new Error("Could not read the saved image.")); reader.readAsDataURL(blob);
      });
      setGeneratedRender({ imageData, mimeType: blob.type || "image/jpeg", styleId: conceptManifest.styleId, styleName: conceptManifest.styleName });
      setCurrentAcceptedRender({ imageData, mimeType: blob.type || "image/jpeg", styleId: conceptManifest.styleId, styleName: conceptManifest.styleName });
      setConceptDocumentId(id); setConceptWorkspaceProject(selectedProject); setConceptCandidate(revision.status === "candidate" ? revision : null); setConceptAccepted(revision.status === "accepted");
    } catch (cause) { setConceptError(cause instanceof Error ? cause.message : "Could not restore concept."); }
    finally { setConceptBusy(false); }
  };
  const previewConceptRevision = async (revision: RenderRevision) => {
    if (!activeConceptDetail) return;
    const conceptManifest = revision.manifest;
    if (conceptManifest.mode !== "concept") return;
    try {
      const image = activeConceptDetail.files.find(file => file.id === conceptManifest.imageFileId);
      if (!image) throw new Error("Saved concept image is missing.");
      const response = await fetch(image.url, { credentials: "include" });
      if (!response.ok) throw new Error("Could not load saved concept preview.");
      const blob = await response.blob();
      const imageData = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(",")[1]); reader.onerror = () => reject(new Error("Could not read the saved image.")); reader.readAsDataURL(blob);
      });
      setGeneratedRender({ imageData, mimeType: blob.type || "image/jpeg", styleId: conceptManifest.styleId, styleName: conceptManifest.styleName });
      setConceptCandidate(revision.status === "candidate" ? revision : null);
      setConceptAccepted(revision.status === "accepted");
      setConceptError("");
    } catch (cause) { setConceptError(cause instanceof Error ? cause.message : "Could not preview revision."); }
  };
  const restoreConceptRevision = async (revision: RenderRevision) => {
    if (!conceptDocumentId || !activeConceptDetail) return;
    setConceptBusy(true); setConceptError("");
    try {
      await renderWorkspaceApi.restore(conceptDocumentId, revision.id, activeConceptDetail.lockVersion);
      await reopenConceptDocument(conceptDocumentId);
      await refetchActiveConcept();
    } catch (cause) { setConceptError(cause instanceof Error ? cause.message : "Could not restore accepted concept."); }
    finally { setConceptBusy(false); }
  };

  const compressImageOnClient = async (file: File, maxWidth = 1024, maxHeight = 1024, quality = 0.8): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        
        if (width > maxWidth || height > maxHeight) {
          const ratio = Math.min(maxWidth / width, maxHeight / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not get canvas context'));
          return;
        }
        
        ctx.drawImage(img, 0, 0, width, height);
        
        canvas.toBlob(
          (blob) => {
            if (blob) {
              console.log(`Image compressed: ${file.size} -> ${blob.size} bytes`);
              resolve(blob);
            } else {
              reject(new Error('Failed to compress image'));
            }
          },
          'image/jpeg',
          quality
        );
      };
      img.onerror = () => reject(new Error('Failed to load image'));
      img.src = URL.createObjectURL(file);
    });
  };

  const fetchImageAsBase64 = async (imagePath: string): Promise<{ data: string; mimeType: string } | null> => {
    try {
      const response = await fetch(imagePath, { credentials: 'include' });
      if (!response.ok) return null;
      
      const blob = await response.blob();
      const mimeType = blob.type || 'image/jpeg';
      
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          const base64 = (reader.result as string).split(',')[1];
          resolve({ data: base64, mimeType });
        };
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch {
      return null;
    }
  };

  const addCatalogueItemAsReference = async (item: CatalogueItem) => {
    if (referenceItems.length >= 3) {
      toast({
        title: "Limit Reached",
        description: "Maximum 3 reference items allowed",
        variant: "destructive"
      });
      return;
    }

    if (referenceItems.find(r => r.id === item.id)) {
      toast({
        title: "Already Added",
        description: "This item is already in your references",
        variant: "destructive"
      });
      return;
    }

    const imagePath = item.aiImagePath || item.filePath;
    let imageData: string | undefined;
    let imageMimeType: string | undefined;

    if (imagePath) {
      const imageResult = await fetchImageAsBase64(imagePath);
      if (imageResult) {
        imageData = imageResult.data;
        imageMimeType = imageResult.mimeType;
      }
    }

    const newReference: ReferenceItem = {
      id: item.id,
      name: `${item.subcategory}${item.vendorBrand ? ` - ${item.vendorBrand}` : ''}`,
      category: item.mainCategory,
      subcategory: item.subcategory,
      vendorBrand: item.vendorBrand || undefined,
      description: item.description || undefined,
      aiPromptHints: item.aiPromptHints || undefined,
      placementInstruction: "",
      imageData,
      imageMimeType,
      imagePath: imagePath || undefined,
    };

    setReferenceItems(prev => [...prev, newReference]);
    toast({
      title: "Item Added",
      description: `${newReference.name} added to references`
    });
  };

  const removeReferenceItem = (id: string) => {
    setReferenceItems(prev => prev.filter(item => item.id !== id));
  };

  const updateReferenceInstruction = (id: string, instruction: string) => {
    setReferenceItems(prev => 
      prev.map(item => 
        item.id === id ? { ...item, placementInstruction: instruction } : item
      )
    );
  };

  const handleReferencePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>, photoType: 'existing_space') => {
    const files = e.target.files;
    if (!files) return;

    if (referencePhotos.length + files.length > 5) {
      toast({
        title: "Limit Reached",
        description: "Maximum 5 reference photos allowed",
        variant: "destructive"
      });
      return;
    }

    const newPhotos: ReferencePhoto[] = [];
    Array.from(files).forEach((file) => {
      if (!file.type.startsWith('image/')) {
        toast({
          title: "Invalid File",
          description: `${file.name} is not an image`,
          variant: "destructive"
        });
        return;
      }

      const id = `ref-photo-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      const previewUrl = URL.createObjectURL(file);
      
      newPhotos.push({
        id,
        file,
        previewUrl,
        type: photoType,
        description: ''
      });
    });

    if (newPhotos.length > 0) {
      setReferencePhotos(prev => [...prev, ...newPhotos]);
      toast({
        title: "Photos Added",
        description: `${newPhotos.length} reference photo(s) added`
      });
    }

    // Reset input value via event target
    e.target.value = '';
  };

  const removeReferencePhoto = (id: string) => {
    setReferencePhotos(prev => {
      const photo = prev.find(p => p.id === id);
      if (photo && photo.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(photo.previewUrl);
      }
      return prev.filter(p => p.id !== id);
    });
  };

  const updateReferencePhotoDescription = (id: string, description: string) => {
    setReferencePhotos(prev =>
      prev.map(photo =>
        photo.id === id ? { ...photo, description } : photo
      )
    );
  };

  const handleAssetPickerSelectForSourceImage = async (asset: SelectedAsset) => {
    try {
      let file: File;
      let url: string;

      if (asset.type === 'external' && asset.file) {
        file = asset.file;
        url = URL.createObjectURL(asset.file);
      } else if (asset.previewUrl) {
        const response = await fetch(asset.previewUrl);
        const blob = await response.blob();
        const ext = blob.type.includes('png') ? '.png' : blob.type.includes('webp') ? '.webp' : '.jpg';
        file = new File([blob], `${asset.displayName}${ext}`, { type: blob.type || 'image/jpeg' });
        url = asset.previewUrl;
      } else {
        toast({ title: "Error", description: "Could not load the selected asset", variant: "destructive" });
        return;
      }

      setSelectedFile(file);
      setPreviewUrl(url);
      setShowAssetPickerForSourceImage(false);
      toast({ title: "Asset Loaded", description: `${asset.displayName} set as source image` });
    } catch (error) {
      console.error('Error loading asset as source image:', error);
      toast({ title: "Error", description: "Failed to load asset as source image", variant: "destructive" });
    }
  };

  const handleAssetPickerSelect = async (asset: SelectedAsset) => {
    if (referencePhotos.length >= 5) {
      toast({
        title: "Limit Reached",
        description: "Maximum 5 reference photos allowed",
        variant: "destructive"
      });
      return;
    }

    try {
      let file: File;
      let previewUrl: string;

      if (asset.type === 'external' && asset.file) {
        file = asset.file;
        previewUrl = asset.previewUrl || URL.createObjectURL(asset.file);
      } else if (asset.previewUrl) {
        const response = await fetch(asset.previewUrl);
        const blob = await response.blob();
        file = new File([blob], `${asset.displayName}.jpg`, { type: blob.type || 'image/jpeg' });
        previewUrl = asset.previewUrl;
      } else {
        toast({
          title: "Error",
          description: "Could not load the selected asset",
          variant: "destructive"
        });
        return;
      }

      const newPhoto: ReferencePhoto = {
        id: Date.now().toString(),
        file,
        previewUrl,
        type: 'existing_space',
        description: asset.description || asset.displayName
      };

      setReferencePhotos(prev => [...prev, newPhoto]);
      setShowAssetPicker(false);
      
      toast({
        title: "Asset Added",
        description: `${asset.displayName} has been added as a reference photo`
      });
    } catch (error) {
      console.error('Error adding asset as reference:', error);
      toast({
        title: "Error",
        description: "Failed to add asset as reference photo",
        variant: "destructive"
      });
    }
  };

  const handleAssetPickerSelectForMaterials = async (asset: SelectedAsset) => {
    if (referenceItems.length >= 3) {
      toast({
        title: "Limit Reached",
        description: "Maximum 3 reference materials allowed",
        variant: "destructive"
      });
      return;
    }

    try {
      let imagePath = asset.previewUrl;
      let imageData: string | undefined;
      let imageMimeType: string | undefined;
      
      if (asset.previewUrl) {
        const response = await fetch(asset.previewUrl);
        const blob = await response.blob();
        const reader = new FileReader();
        const base64Promise = new Promise<string>((resolve) => {
          reader.onloadend = () => resolve(reader.result as string);
          reader.readAsDataURL(blob);
        });
        const base64 = await base64Promise;
        const [header, data] = base64.split(',');
        imageData = data;
        imageMimeType = header.match(/data:(.*);/)?.[1] || 'image/jpeg';
      }

      const newItem: ReferenceItem = {
        id: asset.id || Date.now().toString(),
        name: asset.displayName,
        category: 'Saved Assets',
        subcategory: asset.type || '',
        vendorBrand: undefined,
        description: asset.description || undefined,
        aiPromptHints: asset.aiPromptHints || undefined,
        placementInstruction: "",
        imageData,
        imageMimeType,
        imagePath: imagePath || undefined,
      };

      setReferenceItems(prev => [...prev, newItem]);
      setShowAssetPickerForMaterials(false);
      
      toast({
        title: "Material Added",
        description: `${asset.displayName} has been added as a reference material`
      });
    } catch (error) {
      console.error('Error adding asset as reference material:', error);
      toast({
        title: "Error",
        description: "Failed to add asset as reference material",
        variant: "destructive"
      });
    }
  };

  const generateFromImageMutation = useMutation({
    mutationFn: async (data: { file: File; styleId: string; customPrompt?: string; referenceItems?: ReferenceItem[]; referencePhotos?: ReferencePhoto[] }) => {
      abortControllerRef.current = new AbortController();
      
      const compressedBlob = await compressImageOnClient(data.file);
      const compressedFile = new File([compressedBlob], 'compressed.jpg', { type: 'image/jpeg' });
      
      const formData = new FormData();
      formData.append('image', compressedFile);
      formData.append('styleId', data.styleId);
      if (data.customPrompt) {
        formData.append('customPrompt', data.customPrompt);
      }
      if (data.referenceItems && data.referenceItems.length > 0) {
        formData.append('referenceItems', JSON.stringify(data.referenceItems));
      }
      
      if (data.referencePhotos && data.referencePhotos.length > 0) {
        const compressedRefPhotos = await Promise.all(
          data.referencePhotos.map(async (photo, index) => {
            const compressed = await compressImageOnClient(photo.file, 512, 512, 0.7);
            return new File([compressed], `ref-photo-${index}.jpg`, { type: 'image/jpeg' });
          })
        );
        
        compressedRefPhotos.forEach((photo, index) => {
          formData.append(`referencePhotos`, photo);
        });
        
        const refPhotoMeta = data.referencePhotos.map(p => ({
          type: p.type,
          description: p.description
        }));
        formData.append('referencePhotosMeta', JSON.stringify(refPhotoMeta));
      }
      
      const response = await fetch('/api/ai-renders/generate', {
        method: 'POST',
        body: formData,
        credentials: 'include',
        signal: abortControllerRef.current.signal,
      });
      
      if (!response.ok) {
        const contentType = response.headers.get('content-type');
        if (contentType && contentType.includes('application/json')) {
          const error = await response.json();
          throw new Error(error.error || 'Failed to generate render');
        } else {
          if (response.status === 413) {
            throw new Error('Image is too large. Please use a smaller image (under 2MB).');
          }
          if (response.status === 504 || response.status === 502) {
            throw new Error('Request timed out. The AI generation is taking longer than expected. Please try again with a smaller image.');
          }
          if (response.status === 503) {
            throw new Error('SERVICE_TEMPORARILY_BUSY');
          }
          throw new Error(`Server error (${response.status}). Please try again.`);
        }
      }
      
      const contentType = response.headers.get('content-type');
      if (!contentType || !contentType.includes('application/json')) {
        throw new Error('Unexpected server response. Please try again.');
      }
      
      return response.json();
    },
    onSuccess: async (data) => {
      const style = styles.find(s => s.id === selectedStyle);
      const nextRender = {
        imageData: data.imageData,
        mimeType: data.mimeType,
        styleId: selectedStyle,
        styleName: style?.name || selectedStyle
      };
      await stageRenderCandidate(nextRender, selectedFile, customPrompt);
      toast({ title: "Render Generated", description: "Your AI render is ready!" });
    },
    onError: (error: any) => {
      if (error.name === 'AbortError') {
        return;
      }
      const message = error.message || "Failed to generate render";
      
      // Check for 503 service busy error - offer auto-retry
      const isServiceBusy = message === 'SERVICE_TEMPORARILY_BUSY' || 
                            message.includes('temporarily busy') ||
                            message.includes('temporarily unavailable') || 
                            message.includes('Too many recent failures');
      
      if (isServiceBusy) {
        // Start retry countdown
        startRetryCountdown({
          file: selectedFile,
          style: selectedStyle,
          prompt: customPrompt
        });
        toast({ 
          title: "AI Service Busy", 
          description: "The AI is temporarily busy. Auto-retry will be available in 30 seconds.", 
          variant: "destructive" 
        });
        return;
      }
      
      // Categorize other errors for appropriate messaging
      const isTimeout = message.includes('timed out') || message.includes('90 seconds') || message.includes('timeout');
      const isValidationError = message.includes('Please upload') || message.includes('Unsupported image') || 
                                message.includes('too small') || message.includes('Invalid image') ||
                                message.includes('Please select') || message.includes('No image data provided');
      
      let title = "Generation Failed";
      let description = message;
      
      if (isTimeout) {
        title = "Generation Timed Out";
        description = "The AI took too long. Try with a smaller image or fewer reference items.";
      } else if (isValidationError) {
        title = "Invalid Input";
        description = message; // Show the exact validation error
      }
      
      toast({ title, description, variant: "destructive" });
    },
  });

  const generateFromDescriptionMutation = useMutation({
    mutationFn: async (data: { description: string; styleId: string }) => {
      return apiRequest('POST', '/api/ai-renders/generate-from-description', data);
    },
    onSuccess: async (data: any) => {
      const style = styles.find(s => s.id === selectedStyle);
      const nextRender = {
        imageData: data.imageData,
        mimeType: data.mimeType,
        styleId: selectedStyle,
        styleName: style?.name || selectedStyle
      };
      await stageRenderCandidate(nextRender, null, textDescription);
      toast({ title: "Render Generated", description: "Your concept render is ready!" });
    },
    onError: (error: any) => {
      const message = error.message || "Failed to generate render";
      
      // Categorize errors for appropriate messaging
      const isTimeout = message.includes('timed out') || message.includes('90 seconds') || message.includes('timeout');
      const isCircuitBreaker = message.includes('temporarily unavailable') || message.includes('Too many recent failures');
      
      let title = "Generation Failed";
      let description = message;
      
      if (isTimeout) {
        title = "Generation Timed Out";
        description = "The AI took too long. Try a simpler description.";
      } else if (isCircuitBreaker) {
        title = "AI Temporarily Unavailable";
        description = "The AI service is busy. Please wait a moment and try again.";
      }
      
      toast({ title, description, variant: "destructive" });
    },
  });

  const saveToAssetsMutation = useMutation({
    mutationFn: async (data: { imageData: string; mimeType: string; displayName?: string; description?: string; aiPromptHints?: string }) => {
      return apiRequest('POST', '/api/ai-renders/save-to-assets', data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/saved-assets'] });
      toast({ title: "Saved to Assets", description: "Image saved to your Saved Assets and ready to use as a reference" });
    },
    onError: (error: any) => {
      toast({ title: "Save Failed", description: error.message || "Failed to save to assets", variant: "destructive" });
    },
  });

  const saveRenderMutation = useMutation({
    mutationFn: async (data: { 
      imageData: string; 
      mimeType: string; 
      projectId: string; 
      styleId: string;
      description?: string;
      originalFilename?: string;
      customName?: string;
      roomType?: string;
      referenceItems?: Array<{
        id: string;
        name: string;
        category: string;
        subcategory: string;
        vendorBrand?: string;
        description?: string;
        aiPromptHints?: string;
        imagePath?: string;
        placementInstruction?: string;
      }>;
    }) => {
      return apiRequest('POST', '/api/ai-renders/save', data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/moodboards'] });
      toast({ title: "Render Saved", description: "Render saved to project renders" });
    },
    onError: (error: any) => {
      toast({ 
        title: "Save Failed", 
        description: error.message || "Failed to save render",
        variant: "destructive" 
      });
    },
  });

  // Auto-retry effect - triggers when countdown completes
  useEffect(() => {
    if (shouldAutoRetry && lastFormData?.file && !generateFromImageMutation.isPending) {
      setShouldAutoRetry(false);
      toast({
        title: "Auto-retrying...",
        description: "Attempting to generate render again.",
      });
      generateFromImageMutation.mutate({
        file: lastFormData.file,
        styleId: lastFormData.style,
        customPrompt: lastFormData.prompt,
        referenceItems: referenceItems,
        referencePhotos: referencePhotos
      });
    }
  }, [shouldAutoRetry, lastFormData, generateFromImageMutation.isPending, referenceItems, referencePhotos]);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setSelectedFile(file);
      setSelectedSavedRenderUrl(null);
      const url = URL.createObjectURL(file);
      setPreviewUrl(url);
    }
  };

  const handleSelectSavedRender = async (render: Moodboard) => {
    try {
      const url = getPreviewUrl(render);
      
      const response = await fetch(url, { credentials: 'include' });
      if (!response.ok) throw new Error('Failed to fetch render image');
      
      const blob = await response.blob();
      const fileName = render.name || render.fileName || 'saved-render.jpg';
      const file = new File([blob], fileName, { type: blob.type || 'image/jpeg' });
      
      setSelectedFile(file);
      setSelectedSavedRenderUrl(url);
      setPreviewUrl(url);
      setShowSavedRendersDialog(false);
      
      toast({ 
        title: "Render Selected", 
        description: `"${render.name || 'Saved render'}" loaded for modification` 
      });
    } catch (error) {
      console.error('Error loading saved render:', error);
      toast({ 
        title: "Error", 
        description: "Failed to load the saved render",
        variant: "destructive" 
      });
    }
  };

  const openRendersPicker = (mode: 'source' | 'refPhoto') => {
    setRenderPickerMode(mode);
    setShowSavedRendersDialog(true);
  };

  const handleSelectSavedRenderAsRefPhoto = async (render: Moodboard) => {
    if (referencePhotos.length >= 5) {
      toast({ title: "Limit Reached", description: "Maximum 5 reference photos allowed", variant: "destructive" });
      return;
    }
    try {
      const url = getPreviewUrl(render);
      const response = await fetch(url, { credentials: 'include' });
      if (!response.ok) throw new Error('Failed to fetch render');
      const blob = await response.blob();
      const fileName = render.name || render.fileName || 'saved-render.jpg';
      const file = new File([blob], fileName, { type: blob.type || 'image/jpeg' });
      const newPhoto: ReferencePhoto = {
        id: `render-ref-${Date.now()}`,
        file,
        previewUrl: URL.createObjectURL(file),
        type: 'existing_space',
        description: render.name || 'Saved render'
      };
      setReferencePhotos(prev => [...prev, newPhoto]);
      setShowSavedRendersDialog(false);
      toast({ title: "Render Added", description: `"${render.name || 'Saved render'}" added as reference photo` });
    } catch {
      toast({ title: "Error", description: "Failed to load the saved render", variant: "destructive" });
    }
  };

  const loadRenderAsSource = async () => {
    if (!generatedRender) return;
    try {
      const base64Response = await fetch(`data:${generatedRender.mimeType};base64,${generatedRender.imageData}`);
      const blob = await base64Response.blob();
      const file = new File([blob], 'iteration.jpg', { type: generatedRender.mimeType });
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setSelectedFile(file);
      setPreviewUrl(URL.createObjectURL(file));
      setActiveTab('image');
      setLeftPanelCollapsed(false);
      setCustomPrompt('');
      setReferenceItems([]);
      setReferencePhotos([]);
      setGeneratedRender(null);
      toast({ title: "Render loaded as source", description: "Write your next instruction in Custom Instructions and click Generate." });
      setTimeout(() => {
        leftPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    } catch {
      toast({ title: "Error", description: "Failed to load render as source image", variant: "destructive" });
    }
  };

  const handleSavedRenderDialogSelect = (render: Moodboard) => {
    if (renderPickerMode === 'source') {
      handleSelectSavedRender(render);
    } else {
      handleSelectSavedRenderAsRefPhoto(render);
    }
  };

  const handleGenerateFromImage = () => {
    if (!selectedProject || !selectedFile || !selectedStyle) {
      toast({ 
        title: !selectedProject ? "Project required" : "Missing Information", 
        description: !selectedProject ? "Select an available project before generation." : "Please select an image and a style",
        variant: "destructive" 
      });
      return;
    }

    generateFromImageMutation.mutate({
      file: selectedFile,
      styleId: selectedStyle,
      customPrompt: customPrompt || undefined,
      referenceItems: referenceItems.length > 0 ? referenceItems : undefined,
      referencePhotos: referencePhotos.length > 0 ? referencePhotos : undefined,
    });
  };

  const handleGenerateFromDescription = () => {
    if (!selectedProject || !textDescription || !selectedStyle) {
      toast({ 
        title: !selectedProject ? "Project required" : "Missing Information", 
        description: !selectedProject ? "Select an available project before generation." : "Please enter a description and select a style",
        variant: "destructive" 
      });
      return;
    }
    
    generateFromDescriptionMutation.mutate({
      description: textDescription,
      styleId: selectedStyle,
    });
  };

  const generateRenderTitle = () => {
    const style = generatedRender?.styleName || "Custom";
    const brief = customPrompt.trim() || textDescription.trim();
    
    if (brief) {
      const truncatedBrief = brief.length > 50 ? brief.substring(0, 47) + "..." : brief;
      return `Render - ${style} - ${truncatedBrief}`;
    }
    return `Render - ${style}`;
  };

  const handleSaveRender = () => {
    if (!generatedRender) return;
    
    saveRenderMutation.mutate({
      imageData: generatedRender.imageData,
      mimeType: generatedRender.mimeType,
      projectId: selectedProject,
      styleId: generatedRender.styleId,
      description: customPrompt || textDescription || "",
      originalFilename: selectedFile?.name || textDescription || "",
      customName: customRenderName.trim() || undefined,
      roomType: selectedRoomType || undefined,
      referenceItems: referenceItems.map(item => ({
        id: item.id,
        name: item.name,
        category: item.category,
        subcategory: item.subcategory,
        vendorBrand: item.vendorBrand,
        description: item.description,
        aiPromptHints: item.aiPromptHints,
        imagePath: item.imagePath,
        placementInstruction: item.placementInstruction,
      })),
    });
  };

  const handleDownload = () => {
    if (!generatedRender) return;
    
    // Extract room name from filename or use description
    let roomName = "Render";
    if (selectedFile?.name) {
      // Remove extension and trailing numbers, clean up
      roomName = selectedFile.name
        .replace(/\.[^/.]+$/, "")
        .replace(/[\s_-]*\d+\s*$/, "")
        .replace(/[-_]+/g, " ")
        .trim()
        .split(" ")
        .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
        .join("-")
        .replace(/'/g, "");
    } else if (textDescription) {
      roomName = textDescription.substring(0, 30).replace(/\s+/g, "-");
    }
    
    const styleName = generatedRender.styleName || generatedRender.styleId;
    
    const link = document.createElement('a');
    link.href = `data:${generatedRender.mimeType};base64,${generatedRender.imageData}`;
    link.download = `${roomName}-${styleName}-${Date.now()}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleClearAll = () => {
    setSelectedFile(null);
    setPreviewUrl(null);
    setGeneratedRender(null);
    setCustomPrompt("");
    setTextDescription("");
    setReferenceItems([]);
    referencePhotos.forEach(photo => {
      if (photo.previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(photo.previewUrl);
      }
    });
    setReferencePhotos([]);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const getCatalogueItemImageUrl = (item: CatalogueItem) => {
    return item.aiImagePath || item.filePath;
  };

  const isGenerating = generateFromImageMutation.isPending || generateFromDescriptionMutation.isPending;
  const isAnyAIWorking = isGenerating;

  useEffect(() => {
    if (isAnyAIWorking && !generationStartTime) {
      setGenerationStartTime(Date.now());
      setElapsedTime(0);
    } else if (!isAnyAIWorking && generationStartTime) {
      setGenerationStartTime(null);
    }
  }, [isAnyAIWorking, generationStartTime]);

  useEffect(() => {
    if (!generationStartTime) return;
    
    const interval = setInterval(() => {
      setElapsedTime(Math.floor((Date.now() - generationStartTime) / 1000));
    }, 1000);
    
    return () => clearInterval(interval);
  }, [generationStartTime]);

  const formatElapsedTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
  };

  if (userLoading) {
    return <div className="flex items-center justify-center h-64"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" /></div>;
  }
  if (userError) {
    return <div className="flex flex-col items-center justify-center h-64 text-center">
      <ShieldAlert className="h-16 w-16 text-destructive mb-4" /><h2 className="text-xl font-semibold mb-2">Unable to Verify Access</h2>
      <p className="text-muted-foreground mb-4">There was a problem checking your permissions. Please try again.</p>
      <Button onClick={() => refetchUser()} data-testid="button-retry-auth"><RefreshCw className="h-4 w-4 mr-2" />Retry</Button>
    </div>;
  }
  if (!isDesignerOrAdmin) return <AccessDenied message="This page is only available to designers and admins." />;
  if (sceneWorkspaceOpen) return <Suspense fallback={<div className="min-h-[70dvh] animate-pulse bg-[#f0eee8]" />}>
    <SceneWorkspace projects={projects} onExit={() => setSceneWorkspaceOpen(false)} />
  </Suspense>;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold" data-testid="heading-ai-renders">AI Render Playground</h1>
          <p className="text-muted-foreground mt-1">
            Generate concept renders using AI to complement your Foyr Neo designs
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => setSceneWorkspaceOpen(true)} data-testid="button-scene-workspace">
            <Layers3 className="h-4 w-4 mr-2" />Measured scene
          </Button>
          <a
            href="https://neo.foyr.com"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2"
          >
            <Button variant="outline" data-testid="button-open-foyr-neo">
              <ExternalLink className="h-4 w-4 mr-2" />
              Open Foyr Neo
            </Button>
          </a>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card ref={leftPanelRef}>
          <CardHeader className="cursor-pointer select-none" onClick={() => setLeftPanelCollapsed(c => !c)}>
            <CardTitle className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wand2 className="h-5 w-5 text-primary" />
                Generate Render
              </div>
              <Button variant="ghost" size="icon" tabIndex={-1} onClick={e => { e.stopPropagation(); setLeftPanelCollapsed(c => !c); }}>
                {leftPanelCollapsed ? <Plus className="h-4 w-4" /> : <X className="h-4 w-4" />}
              </Button>
            </CardTitle>
            {!leftPanelCollapsed && (
              <CardDescription>
                Upload a room photo or describe your space to generate styled renders
              </CardDescription>
            )}
          </CardHeader>
          {!leftPanelCollapsed && <CardContent className="space-y-4">
            <div>
              <Label htmlFor="generation-project">Project workspace</Label>
              <Select value={selectedProject} onValueChange={value => {
                if (value !== selectedProject) {
                  setConceptDocumentId(null); setConceptWorkspaceProject(value); setConceptCandidate(null);
                  setConceptAccepted(false); setCurrentAcceptedRender(null); setGeneratedRender(null);
                }
                setSelectedProject(value);
              }}>
                <SelectTrigger id="generation-project" className="mt-2"><SelectValue placeholder="Choose a project before generating" /></SelectTrigger>
                <SelectContent>{sortProjectsForDropdown(projects).map(project => <SelectItem key={project.id} value={String(project.id)}>{project.projectName}</SelectItem>)}</SelectContent>
              </Select>
              {!selectedProject && <p className="mt-1 text-xs text-amber-700">A project is required to save generated candidates in the workspace.</p>}
            </div>
            {selectedProject && conceptDocuments.length > 0 && <div className="rounded-md border p-3">
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold"><History className="h-3.5 w-3.5" />Saved concept workspaces</div>
              <div className="flex flex-wrap gap-2">{conceptDocuments.slice(0, 5).map(document => <Button key={document.id} size="sm" variant="outline" onClick={() => void reopenConceptDocument(document.id)} disabled={conceptBusy}>{document.name}</Button>)}</div>
              {activeConceptDetail && <div className="mt-3 border-t pt-3">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Revision compare · selecting previews; restore creates a branch</p>
                <div className="space-y-2">{[...activeConceptDetail.revisions].reverse().map(revision => <div key={revision.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/40 px-2.5 py-2">
                  <span className="min-w-0 flex-1 truncate text-xs">{revision.label} · {revision.status} · {new Date(revision.createdAt).toLocaleDateString()}</span>
                  <Button size="sm" variant="ghost" onClick={() => void previewConceptRevision(revision)}>Preview</Button>
                  {revision.status === "accepted" && revision.id !== activeConceptDetail.headId && <Button size="sm" variant="outline" onClick={() => void restoreConceptRevision(revision)} disabled={conceptBusy}>Restore</Button>}
                </div>)}</div>
              </div>}
            </div>}
            {conceptError && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{conceptError}</p>}
            <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
              <TabsList className="grid w-full grid-cols-3">
                <TabsTrigger value="image" data-testid="tab-image-upload">
                  <ImageIcon className="h-4 w-4 mr-2" />
                  From Image
                </TabsTrigger>
                <TabsTrigger value="description" data-testid="tab-description">
                  <Sparkles className="h-4 w-4 mr-2" />
                  From Description
                </TabsTrigger>
                <TabsTrigger value="elevation" data-testid="tab-elevation-artwork">
                  <ScanEye className="h-4 w-4 mr-2" />
                  Artwork
                </TabsTrigger>
              </TabsList>

              <TabsContent value="image" className="space-y-4 mt-4">
                <div>
                  <Label htmlFor="image-upload">Source Image</Label>
                  <div className="mt-2 flex gap-2">
                    <input
                      id="image-upload"
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleFileSelect}
                      className="hidden"
                      data-testid="input-image-upload"
                    />
                    <Button
                      variant="outline"
                      onClick={() => fileInputRef.current?.click()}
                      data-testid="button-choose-file"
                    >
                      <Upload className="h-4 w-4 mr-2" />
                      Choose file
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => setShowAssetPickerForSourceImage(true)}
                      data-testid="button-select-saved-asset-source"
                      title="Use a saved asset as source image"
                    >
                      <FolderOpen className="h-4 w-4 mr-2" />
                      Assets
                    </Button>
                    <Button 
                      variant="outline" 
                      onClick={() => openRendersPicker('source')}
                      disabled={savedRenders.length === 0}
                      data-testid="button-select-saved-render"
                      title="Use a previously generated render"
                    >
                      <ImagePlus className="h-4 w-4 mr-2" />
                      Renders
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    On Mac, your Photos library appears in the sidebar of the file browser. On iPhone, tap here to open your camera roll.
                  </p>
                  {previewUrl && (
                    <div className="mt-3 relative inline-block">
                      <img 
                        src={previewUrl} 
                        alt="Preview" 
                        className="max-h-48 rounded-lg border object-contain"
                        data-testid="image-preview"
                      />
                      {selectedSavedRenderUrl && (
                        <Badge className="absolute top-2 left-2" variant="secondary">
                          From Saved
                        </Badge>
                      )}
                      <button
                        type="button"
                        className="absolute top-1 right-1 h-5 w-5 rounded-full bg-background/70 hover:bg-background flex items-center justify-center text-muted-foreground hover:text-foreground shadow-sm transition-colors"
                        onClick={() => {
                          setSelectedFile(null);
                          setPreviewUrl(null);
                          setSelectedSavedRenderUrl(null);
                          if (fileInputRef.current) fileInputRef.current.value = "";
                        }}
                        data-testid="button-clear-source-image"
                        title="Remove this image"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <Label htmlFor="custom-prompt">Custom Instructions (Optional)</Label>
                  <Textarea
                    id="custom-prompt"
                    placeholder="Describe specific changes you want, e.g.:
• Replace the sofa with the one from the reference photo
• Change the coffee table to a round marble one
• Add a floor lamp in the corner"
                    value={customPrompt}
                    onChange={(e) => setCustomPrompt(e.target.value)}
                    className="mt-2 min-h-[100px]"
                    data-testid="input-custom-prompt"
                  />
                </div>

                <div className="border rounded-lg bg-muted/30">
                  <button
                    type="button"
                    className="w-full flex items-center justify-between p-3 text-left"
                    onClick={() => setRefMaterialsOpen(o => !o)}
                  >
                    <div className="flex items-center gap-2">
                      <Palette className="h-4 w-4 text-primary" />
                      <span className="text-sm font-medium">Reference Materials</span>
                      <Badge variant="outline" className="text-xs">{referenceItems.length}/3</Badge>
                    </div>
                    <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${refMaterialsOpen ? "rotate-180" : ""}`} />
                  </button>
                  {refMaterialsOpen && (
                    <div className="px-3 pb-3 space-y-2">
                      <div className="flex gap-1 flex-wrap">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setShowCatalogueBrowser(true)}
                          disabled={referenceItems.length >= 3}
                          data-testid="button-add-from-catalogue"
                        >
                          <Palette className="h-4 w-4 mr-1" />
                          Catalogue
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setShowAssetPickerForMaterials(true)}
                          disabled={referenceItems.length >= 3}
                          data-testid="button-add-from-saved-assets"
                        >
                          <FolderOpen className="h-4 w-4 mr-1" />
                          Saved Assets
                        </Button>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Select furniture, finishes, or materials from your catalogue or saved assets
                      </p>
                      {referenceItems.length === 0 ? (
                        <div className="text-center py-3 text-muted-foreground text-sm">
                          No reference items added
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {referenceItems.map((item) => (
                            <div key={item.id} className="bg-background rounded-md border p-2">
                              <div className="flex items-start gap-2">
                                {item.imagePath && (
                                  <img
                                    src={item.imagePath}
                                    alt={item.name}
                                    className="w-12 h-12 object-cover rounded"
                                  />
                                )}
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center justify-between">
                                    <span className="text-sm font-medium truncate">{item.name}</span>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-6 w-6 shrink-0"
                                      onClick={() => removeReferenceItem(item.id)}
                                      data-testid={`button-remove-reference-${item.id}`}
                                    >
                                      <X className="h-3 w-3" />
                                    </Button>
                                  </div>
                                  <span className="text-xs text-muted-foreground">{item.category}</span>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="border rounded-lg bg-muted/30">
                  <button
                    type="button"
                    className="w-full flex items-center justify-between p-3 text-left"
                    onClick={() => setRefPhotosOpen(o => !o)}
                  >
                    <div className="flex items-center gap-2">
                      <Camera className="h-4 w-4 text-primary" />
                      <span className="text-sm font-medium">Reference Photos</span>
                      <Badge variant="outline" className="text-xs">{referencePhotos.length}/5</Badge>
                    </div>
                    <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${refPhotosOpen ? "rotate-180" : ""}`} />
                  </button>
                  {refPhotosOpen && (
                    <div className="px-3 pb-3 space-y-2">
                      <div className="flex gap-1 flex-wrap">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            const input = document.createElement('input');
                            input.type = 'file';
                            input.accept = 'image/*';
                            input.multiple = true;
                            input.onchange = (e) => handleReferencePhotoUpload(e as any, 'existing_space');
                            input.click();
                          }}
                          disabled={referencePhotos.length >= 5}
                          data-testid="button-add-existing-photo"
                        >
                          <Camera className="h-4 w-4 mr-1" />
                          Existing
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setShowAssetPicker(true)}
                          disabled={referencePhotos.length >= 5}
                          data-testid="button-add-saved-asset"
                        >
                          <FolderOpen className="h-4 w-4 mr-1" />
                          Saved Assets
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => openRendersPicker('refPhoto')}
                          disabled={referencePhotos.length >= 5 || savedRenders.length === 0}
                          data-testid="button-add-from-renders"
                          title="Pick from previously saved renders"
                        >
                          <ImagePlus className="h-4 w-4 mr-1" />
                          Renders
                        </Button>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Add existing space photos, saved assets, or previously generated renders
                      </p>
                      {referencePhotos.length === 0 ? (
                        <div className="text-center py-3 text-muted-foreground text-sm">
                          No reference photos added
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {referencePhotos.map((photo) => (
                            <div key={photo.id} className="flex gap-3 p-2 border rounded-lg bg-background">
                              <div className="relative shrink-0">
                                <img
                                  src={photo.previewUrl}
                                  alt={`Reference ${photo.type}`}
                                  className="w-16 h-16 object-cover rounded"
                                />
                                <Badge 
                                  className="absolute -top-1 -left-1 text-[10px] px-1 py-0"
                                  variant="secondary"
                                >
                                  Ref
                                </Badge>
                              </div>
                              <div className="flex-1 flex flex-col min-w-0">
                                <Textarea
                                  placeholder="Describe what item to copy from this photo (e.g., 'the teal velvet sofa' or 'the wooden coffee table')"
                                  value={photo.description}
                                  onChange={(e) => updateReferencePhotoDescription(photo.id, e.target.value)}
                                  className="text-xs flex-1 min-h-[60px] resize-none"
                                  data-testid={`input-photo-desc-${photo.id}`}
                                />
                              </div>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
                                onClick={() => removeReferencePhoto(photo.id)}
                                data-testid={`button-remove-photo-${photo.id}`}
                              >
                                <X className="h-4 w-4" />
                              </Button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </TabsContent>

              <TabsContent value="description" className="space-y-4 mt-4">
                <div>
                  <Label htmlFor="description">Describe Your Space</Label>
                  <Textarea
                    id="description"
                    placeholder="E.g., A spacious living room with large windows facing a garden, high ceilings, and an open floor plan connecting to the dining area..."
                    value={textDescription}
                    onChange={(e) => setTextDescription(e.target.value)}
                    className="mt-2 min-h-[120px]"
                    data-testid="input-space-description"
                  />
                </div>
              </TabsContent>
              <TabsContent value="elevation" className="space-y-4 mt-4">
                <ElevationArtworkRender
                  projects={projects}
                  projectId={selectedProject}
                  draftScope={user?.id || "authenticated-user"}
                  onProjectChange={setSelectedProject}
                  onPreview={render => { void stageRenderCandidate(render, null, "Elevation artwork composition"); }}
                />
              </TabsContent>
            </Tabs>

            {activeTab !== "elevation" && <div>
              <Label htmlFor="style-select">Design Style</Label>
              <Select value={selectedStyle} onValueChange={setSelectedStyle}>
                <SelectTrigger className="mt-2" data-testid="select-style">
                  <SelectValue placeholder="Select a style" />
                </SelectTrigger>
                <SelectContent>
                  {styles.map((style) => (
                    <SelectItem key={style.id} value={style.id}>
                      {style.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {selectedStyle && (
                <p className="text-sm text-muted-foreground mt-2">
                  {styles.find(s => s.id === selectedStyle)?.prompt}
                </p>
              )}
            </div>}

            {activeTab !== "elevation" && <div className="flex gap-2">
              {isGenerating ? (
                <>
                  <Button 
                    disabled
                    className="flex-1"
                    data-testid="button-generate"
                  >
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Generating... {elapsedTime > 0 && `(${formatElapsedTime(elapsedTime)})`}
                  </Button>
                  <Button 
                    variant="destructive" 
                    onClick={cancelGeneration}
                    data-testid="button-cancel-generation"
                  >
                    <X className="h-4 w-4 mr-2" />
                    Cancel
                  </Button>
                </>
              ) : (
                <>
                  <Button 
                    onClick={handleGenerateFromImage}
                    disabled={!selectedStyle}
                    className="flex-1"
                    data-testid="button-generate"
                  >
                    <Wand2 className="h-4 w-4 mr-2" />
                    Generate Render
                  </Button>
                  <Button 
                    variant="outline" 
                    onClick={handleClearAll}
                    data-testid="button-clear"
                  >
                    <RefreshCw className="h-4 w-4" />
                  </Button>
                </>
              )}
            </div>}
            
            {isGenerating && elapsedTime > 30 && (
              <p className="text-xs text-muted-foreground text-center">
                AI generation can take up to 90 seconds. Click Cancel to stop and try again.
              </p>
            )}
          </CardContent>}
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ImageIcon className="h-5 w-5 text-primary" />
              Generated Result
            </CardTitle>
            <CardDescription>
              Preview your AI-generated render and save it to your project
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {generatedRender ? (
              <>
                <div className="relative group" ref={gridContainerRef}>
                  <img 
                    src={`data:${generatedRender.mimeType};base64,${generatedRender.imageData}`}
                    alt="Generated Render"
                    className="w-full rounded-lg border cursor-pointer hover:opacity-90 transition-opacity"
                    data-testid="image-generated-render"
                    onClick={() => !gridInteractive && setShowFullSize(true)}
                  />
                  
                  {showGrid && (
                    <div 
                      className={`absolute inset-0 rounded-lg overflow-hidden ${gridInteractive ? '' : 'pointer-events-none'}`}
                      data-testid="grid-overlay"
                    >
                      {/* Base grid lines */}
                      <div 
                        className="absolute inset-0 pointer-events-none"
                        style={{
                          backgroundImage: `
                            linear-gradient(to right, rgba(100, 100, 255, ${gridOpacity}) 1px, transparent 1px),
                            linear-gradient(to bottom, rgba(100, 100, 255, ${gridOpacity}) 1px, transparent 1px)
                          `,
                          backgroundSize: `${gridSize}px ${gridSize}px`,
                        }}
                      />
                      
                      {/* Interactive cells overlay */}
                      {gridInteractive && gridContainerRef.current && (() => {
                        const width = gridContainerRef.current.offsetWidth;
                        const height = gridContainerRef.current.offsetHeight;
                        const cols = Math.ceil(width / gridSize);
                        const rows = Math.ceil(height / gridSize);
                        const cells = [];
                        
                        for (let row = 0; row < rows; row++) {
                          for (let col = 0; col < cols; col++) {
                            const isSelected = selectedGridCell?.col === col && selectedGridCell?.row === row;
                            cells.push(
                              <div
                                key={`${col}-${row}`}
                                className={`absolute cursor-pointer transition-colors border ${
                                  isSelected 
                                    ? 'bg-primary/30 border-primary' 
                                    : 'hover:bg-primary/20 border-transparent hover:border-primary/50'
                                }`}
                                style={{
                                  left: col * gridSize,
                                  top: row * gridSize,
                                  width: gridSize,
                                  height: gridSize,
                                }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedGridCell(isSelected ? null : { col, row });
                                }}
                                title={getCellLabel(col, row)}
                                data-testid={`grid-cell-${col}-${row}`}
                              >
                                {isSelected && (
                                  <span className="absolute top-1 left-1 text-xs font-bold text-primary bg-background/80 px-1 rounded">
                                    {getCellLabel(col, row)}
                                  </span>
                                )}
                              </div>
                            );
                          }
                        }
                        return cells;
                      })()}
                    </div>
                  )}
                  
                  <Badge className="absolute top-2 right-2">
                    {generatedRender.styleName}
                  </Badge>
                  
                  <div className="absolute top-2 left-2 flex gap-1">
                    <Button
                      size="icon"
                      variant={showGrid ? "default" : "secondary"}
                      className="h-8 w-8"
                      onClick={() => {
                        setShowGrid(!showGrid);
                        if (showGrid) {
                          setGridInteractive(false);
                          setSelectedGridCell(null);
                        }
                      }}
                      data-testid="button-toggle-grid"
                    >
                      <Grid3X3 className="h-4 w-4" />
                    </Button>
                    
                    {showGrid && (
                      <>
                        <Button
                          size="icon"
                          variant={gridInteractive ? "default" : "secondary"}
                          className="h-8 w-8"
                          onClick={() => setGridInteractive(!gridInteractive)}
                          title={gridInteractive ? "Exit cell selection mode" : "Select a cell to target"}
                          data-testid="button-toggle-grid-interactive"
                        >
                          <Search className="h-4 w-4" />
                        </Button>
                        
                        <Popover open={showGridSettings} onOpenChange={setShowGridSettings}>
                          <PopoverTrigger asChild>
                            <Button
                              size="icon"
                              variant="secondary"
                              className="h-8 w-8"
                              data-testid="button-grid-settings"
                            >
                              <Settings2 className="h-4 w-4" />
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-64" align="start">
                            <div className="space-y-4">
                              <div>
                                <Label className="text-xs">Grid Size: {gridSize}px</Label>
                                <Slider
                                  value={[gridSize]}
                                  onValueChange={(v) => setGridSize(Math.max(10, v[0]))}
                                  min={10}
                                  max={100}
                                  step={5}
                                  className="mt-2"
                                  data-testid="slider-grid-size"
                                />
                              </div>
                              <div>
                                <Label className="text-xs">Opacity: {Math.round(gridOpacity * 100)}%</Label>
                                <Slider
                                  value={[gridOpacity * 100]}
                                  onValueChange={(v) => setGridOpacity(Math.max(0.05, v[0] / 100))}
                                  min={5}
                                  max={80}
                                  step={5}
                                  className="mt-2"
                                  data-testid="slider-grid-opacity"
                                />
                              </div>
                            </div>
                          </PopoverContent>
                        </Popover>
                      </>
                    )}
                  </div>
                  
                  <Button
                    size="icon"
                    variant="secondary"
                    className="absolute bottom-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity"
                    onClick={() => setShowFullSize(true)}
                    data-testid="button-view-fullsize"
                  >
                    <Maximize2 className="h-4 w-4" />
                  </Button>
                </div>
                <div className={`rounded-lg border p-3 ${conceptCandidate ? "border-amber-300 bg-amber-50" : conceptAccepted ? "border-emerald-300 bg-emerald-50" : "border-border bg-muted/30"}`}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold">{conceptCandidate ? "Unaccepted candidate" : conceptAccepted ? "Accepted project result" : "Candidate not staged"}</p>
                      <p className="text-xs text-muted-foreground">{conceptCandidate ? "This preview is saved, but it will not become current until accepted." : conceptAccepted ? "The selected image is restored from the saved concept workspace." : "Generated previews are staged as candidates before acceptance."}</p>
                    </div>
                    {conceptCandidate && <div className="flex gap-2">
                      <Button data-testid="button-discard-concept-candidate" size="sm" variant="outline" disabled={conceptBusy} onClick={() => void discardConceptCandidate()}><X className="mr-1 h-4 w-4" />Discard</Button>
                      <Button data-testid="button-accept-concept-candidate" size="sm" disabled={conceptBusy} onClick={() => void acceptConceptCandidate()}><Check className="mr-1 h-4 w-4" />Accept candidate</Button>
                    </div>}
                  </div>
                  {conceptCandidate && currentAcceptedRender && <div className="mt-3 grid grid-cols-[1fr_120px] items-center gap-3 border-t border-amber-200 pt-3">
                    <div><p className="text-xs font-semibold">Current accepted result</p><p className="text-[11px] text-muted-foreground">Candidate preview remains separate until you accept it.</p></div>
                    <img src={`data:${currentAcceptedRender.mimeType};base64,${currentAcceptedRender.imageData}`} alt="Current accepted concept for comparison" className="h-16 w-full rounded border object-cover" />
                  </div>}
                </div>
                <p className="text-xs text-muted-foreground text-center">
                  {gridInteractive 
                    ? "Click on a grid cell to select it for targeted AI modifications"
                    : "Click image to view full size. Enable grid and click magnifying glass to select cells."}
                </p>
                
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={loadRenderAsSource}
                  data-testid="button-edit-render"
                >
                  <Edit3 className="h-4 w-4 mr-2" />
                  Edit Render
                </Button>

                <div className="border rounded-lg p-3 bg-muted/30 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">Happy with the layout?</p>
                    <p className="text-xs text-muted-foreground">Convert it to a photorealistic photograph — same objects, same positions, real materials and lighting.</p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      if (!selectedProject) {
                        toast({ title: "Project required", description: "Select an available project before photoreal editing.", variant: "destructive" });
                        return;
                      }
                      photorealMutation.mutate();
                    }}
                    disabled={photorealMutation.isPending || !selectedProject}
                    className="shrink-0"
                    data-testid="button-make-photorealistic"
                  >
                    {photorealMutation.isPending ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        Converting...
                      </>
                    ) : (
                      <>
                        <ScanEye className="h-4 w-4 mr-2" />
                        Make it Photorealistic?
                      </>
                    )}
                  </Button>
                </div>

                <div>
                  <Label htmlFor="save-project">Save to Project</Label>
                  <Select value={selectedProject} onValueChange={setSelectedProject}>
                    <SelectTrigger className="mt-2" data-testid="select-save-project">
                      <SelectValue placeholder="Select a project" />
                    </SelectTrigger>
                    <SelectContent>
                      {sortProjectsForDropdown(projects).map((project) => (
                        <SelectItem key={project.id} value={project.id}>
                          {project.projectName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <Label htmlFor="save-room-type">Room Type</Label>
                  {(() => {
                    const predefined = ["Living Room", "Bedroom", "Kitchen", "Dining Room", "Bathroom", "Study", "Kids Room", "Guest Room", "Puja Room", "Hallway", "Walk-in Closet", "Balcony", "General"];
                    const isCustom = selectedRoomType !== "" && !predefined.includes(selectedRoomType);
                    return (
                      <div className="mt-2 space-y-2">
                        <Select
                          value={isCustom ? "" : selectedRoomType}
                          onValueChange={(val) => setSelectedRoomType(val)}
                        >
                          <SelectTrigger data-testid="select-room-type">
                            <SelectValue placeholder="Select room type" />
                          </SelectTrigger>
                          <SelectContent>
                            {predefined.map((room) => (
                              <SelectItem key={room} value={room}>{room}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Input
                          placeholder="Or type a custom room name..."
                          value={isCustom ? selectedRoomType : ""}
                          onChange={(e) => setSelectedRoomType(e.target.value)}
                        />
                      </div>
                    );
                  })()}
                </div>

                <div>
                  <Label htmlFor="render-name">Render Name (Optional)</Label>
                  <Input
                    id="render-name"
                    className="mt-2"
                    placeholder="Enter a custom name for this render"
                    value={customRenderName}
                    onChange={(e) => setCustomRenderName(e.target.value)}
                    data-testid="input-render-name"
                  />
                  <p className="text-xs text-muted-foreground mt-1">
                    Leave blank to use auto-generated name
                  </p>
                </div>

                <div className="flex gap-2">
                  <Button 
                    onClick={handleSaveRender}
                    disabled={saveRenderMutation.isPending || !selectedProject}
                    className="flex-1"
                    data-testid="button-save-render"
                  >
                    {saveRenderMutation.isPending ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        Saving...
                      </>
                    ) : (
                      <>
                        <Save className="h-4 w-4 mr-2" />
                        Save to Renders
                      </>
                    )}
                  </Button>
                  <Button 
                    variant="outline" 
                    onClick={handleDownload}
                    data-testid="button-download-render"
                  >
                    <Download className="h-4 w-4 mr-2" />
                    Download
                  </Button>
                </div>
                <Button
                  variant="outline"
                  className="w-full"
                  disabled={saveToAssetsMutation.isPending}
                  onClick={() => {
                    if (!generatedRender) return;
                    saveToAssetsMutation.mutate({
                      imageData: generatedRender.imageData,
                      mimeType: generatedRender.mimeType,
                      description: customPrompt || textDescription || undefined,
                      aiPromptHints: customPrompt || textDescription || undefined,
                    });
                  }}
                  data-testid="button-save-to-assets"
                >
                  {saveToAssetsMutation.isPending ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Saving to Assets...
                    </>
                  ) : (
                    <>
                      <FolderOpen className="h-4 w-4 mr-2" />
                      Save to Saved Assets
                    </>
                  )}
                </Button>
              </>
            ) : lastFormData ? (
              <div className="flex flex-col items-center justify-center h-64 text-muted-foreground border-2 border-dashed rounded-lg border-orange-300 bg-orange-50 dark:bg-orange-900/10">
                <RefreshCw className={`h-12 w-12 mb-4 text-orange-500 ${retryCountdown > 0 ? 'animate-pulse' : ''}`} />
                <p className="text-center font-medium text-orange-700 dark:text-orange-300">
                  {retryAttempts > MAX_AUTO_RETRIES ? 'Auto-retry stopped' : 'AI Service Temporarily Busy'}
                </p>
                <p className="text-sm text-center mt-1 text-orange-500 dark:text-orange-400">
                  Attempt {Math.min(retryAttempts, MAX_AUTO_RETRIES)} of {MAX_AUTO_RETRIES}
                </p>
                <p className="text-sm text-center mt-1 text-orange-600 dark:text-orange-400">
                  {retryAttempts > MAX_AUTO_RETRIES
                    ? 'The service is still busy — try again manually or come back later.'
                    : retryCountdown > 0
                      ? `Auto-retrying in ${retryCountdown}s…`
                      : 'Ready to retry — click below'}
                </p>
                <div className="flex gap-3 mt-4">
                  <Button
                    onClick={() => {
                      cancelRetryCountdown();
                      if (lastFormData?.file) {
                        generateFromImageMutation.mutate({
                          file: lastFormData.file,
                          styleId: lastFormData.style,
                          customPrompt: lastFormData.prompt,
                          referenceItems: referenceItems,
                          referencePhotos: referencePhotos
                        });
                      }
                    }}
                    disabled={generateFromImageMutation.isPending || retryCountdown > 0}
                    data-testid="button-retry-now"
                  >
                    <RefreshCw className="h-4 w-4 mr-2" />
                    {retryCountdown > 0 ? `Retrying in ${retryCountdown}s…` : 'Retry Now'}
                  </Button>
                  <Button
                    variant="outline"
                    onClick={cancelRetryCountdown}
                    data-testid="button-cancel-retry"
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center h-64 text-muted-foreground border-2 border-dashed rounded-lg">
                <Sparkles className="h-12 w-12 mb-4 opacity-50" />
                <p className="text-center">
                  Your generated render will appear here
                </p>
                <p className="text-sm text-center mt-2">
                  Upload an image or describe a space and select a style to begin
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>How It Works</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="text-center p-4">
              <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-primary/10 flex items-center justify-center">
                <Upload className="h-6 w-6 text-primary" />
              </div>
              <h3 className="font-semibold mb-2">1. Upload or Describe</h3>
              <p className="text-sm text-muted-foreground">
                Upload a room photo or describe your space in detail
              </p>
            </div>
            <div className="text-center p-4">
              <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-primary/10 flex items-center justify-center">
                <Wand2 className="h-6 w-6 text-primary" />
              </div>
              <h3 className="font-semibold mb-2">2. Choose a Style</h3>
              <p className="text-sm text-muted-foreground">
                Select from 10+ design styles like Modern, Scandinavian, or Luxury
              </p>
            </div>
            <div className="text-center p-4">
              <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-primary/10 flex items-center justify-center">
                <Sparkles className="h-6 w-6 text-primary" />
              </div>
              <h3 className="font-semibold mb-2">3. Generate & Save</h3>
              <p className="text-sm text-muted-foreground">
                AI transforms your input into a styled concept render
              </p>
            </div>
          </div>

          <div className="mt-6 p-4 bg-muted/50 rounded-lg">
            <h4 className="font-semibold mb-2">Complementing Foyr Neo</h4>
            <p className="text-sm text-muted-foreground">
              AI renders are great for quick concept exploration and client discussions. 
              For precise 3D modeling, furniture placement, and final presentations, 
              continue using <a href="https://neo.foyr.com" target="_blank" rel="noopener noreferrer" className="text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 hover:underline font-medium">Foyr Neo</a>.
            </p>
          </div>
        </CardContent>
      </Card>

      <Dialog open={showSavedRendersDialog} onOpenChange={setShowSavedRendersDialog}>
        <DialogContent className="max-w-[95vw] sm:max-w-3xl max-h-[80vh] overflow-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FolderOpen className="h-5 w-5" />
              {renderPickerMode === 'source' ? 'Select a Saved Render as Source Image' : 'Add a Saved Render as Reference Photo'}
            </DialogTitle>
            <DialogDescription>
              {renderPickerMode === 'source'
                ? 'Click a render to use it as the base image for a new generation.'
                : 'Click a render to add it as a reference photo for this generation.'}
            </DialogDescription>
          </DialogHeader>
          <ScrollArea className="h-[60vh] pr-4">
            {savedRenders.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-48 text-muted-foreground">
                <ImageIcon className="h-12 w-12 mb-4 opacity-50" />
                <p>No saved renders found</p>
                <p className="text-sm mt-1">Generate and save some renders first</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                {savedRenders.map((render) => {
                  const projectName = projects.find(p => p.id.toString() === render.projectId?.toString())?.projectName || "General";
                  return (
                    <div
                      key={render.id}
                      className="group relative rounded-lg border overflow-hidden cursor-pointer hover-elevate"
                      onClick={() => handleSavedRenderDialogSelect(render)}
                      data-testid={`saved-render-${render.id}`}
                    >
                      <img
                        src={getPreviewUrl(render)}
                        alt={render.name || "Saved render"}
                        className="w-full h-32 object-cover"
                      />
                      <div className="p-2 bg-background">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className="text-sm font-medium truncate flex-1">
                            {render.name || render.roomType || "Untitled"}
                          </p>
                          <RecentBadge date={render.uploadedAt} />
                        </div>
                        <p className="text-xs text-muted-foreground truncate">
                          {projectName}
                        </p>
                      </div>
                      <div className="absolute inset-0 bg-primary/10 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <div className="bg-primary text-primary-foreground rounded-full p-2">
                          <Check className="h-4 w-4" />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </ScrollArea>
        </DialogContent>
      </Dialog>

      <Dialog open={showFullSize} onOpenChange={setShowFullSize}>
        <DialogContent className="max-w-[90vw] max-h-[90vh] p-0 overflow-hidden">
          <DialogHeader className="p-4 pb-0">
            <DialogTitle className="flex items-center justify-between">
              <span>AI Generated Render - {generatedRender?.styleName}</span>
            </DialogTitle>
          </DialogHeader>
          {generatedRender && (
            <div className="p-4 pt-2 overflow-auto">
              <div className="relative w-full">
                <img 
                  src={`data:${generatedRender.mimeType};base64,${generatedRender.imageData}`}
                  alt="Generated Render Full Size"
                  className="w-full object-contain max-h-[75vh] rounded-lg"
                  data-testid="image-generated-render-fullsize"
                />
                
                {showGrid && (
                  <div 
                    className="absolute inset-0 rounded-lg pointer-events-none overflow-hidden"
                    style={{
                      backgroundImage: `
                        linear-gradient(to right, rgba(100, 100, 255, ${gridOpacity}) 1px, transparent 1px),
                        linear-gradient(to bottom, rgba(100, 100, 255, ${gridOpacity}) 1px, transparent 1px)
                      `,
                      backgroundSize: `${gridSize}px ${gridSize}px`,
                    }}
                    data-testid="grid-overlay-fullsize"
                  />
                )}
                
                <div className="absolute top-2 left-2 flex gap-1">
                  <Button
                    size="icon"
                    variant={showGrid ? "default" : "secondary"}
                    className="h-8 w-8"
                    onClick={() => setShowGrid(!showGrid)}
                    data-testid="button-toggle-grid-fullsize"
                  >
                    <Grid3X3 className="h-4 w-4" />
                  </Button>
                  
                  {showGrid && (
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button
                          size="icon"
                          variant="secondary"
                          className="h-8 w-8"
                          data-testid="button-grid-settings-fullsize"
                        >
                          <Settings2 className="h-4 w-4" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-64" align="start">
                        <div className="space-y-4">
                          <div>
                            <Label className="text-xs">Grid Size: {gridSize}px</Label>
                            <Slider
                              value={[gridSize]}
                              onValueChange={(v) => setGridSize(Math.max(10, v[0]))}
                              min={10}
                              max={100}
                              step={5}
                              className="mt-2"
                            />
                          </div>
                          <div>
                            <Label className="text-xs">Opacity: {Math.round(gridOpacity * 100)}%</Label>
                            <Slider
                              value={[gridOpacity * 100]}
                              onValueChange={(v) => setGridOpacity(Math.max(0.05, v[0] / 100))}
                              min={5}
                              max={80}
                              step={5}
                              className="mt-2"
                            />
                          </div>
                        </div>
                      </PopoverContent>
                    </Popover>
                  )}
                </div>
              </div>
              
              <div className="flex justify-center gap-2 mt-4">
                <Button onClick={handleDownload} data-testid="button-download-fullsize">
                  <Download className="h-4 w-4 mr-2" />
                  Download
                </Button>
                <Button variant="outline" onClick={() => setShowFullSize(false)}>
                  Close
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Sheet open={showCatalogueBrowser} onOpenChange={setShowCatalogueBrowser}>
        <SheetContent className="w-[400px] sm:w-[540px]">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <Palette className="h-5 w-5" />
              Catalogue Browser
            </SheetTitle>
            <SheetDescription>
              Select items with images to use as AI references
            </SheetDescription>
          </SheetHeader>
          
          <div className="mt-4 space-y-4">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search items..."
                  value={catalogueSearch}
                  onChange={(e) => setCatalogueSearch(e.target.value)}
                  className="pl-9"
                  data-testid="input-catalogue-search"
                />
              </div>
              <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                <SelectTrigger className="w-[180px]" data-testid="select-catalogue-category">
                  <SelectValue placeholder="Category" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Categories</SelectItem>
                  {catalogueCategoryData.map((cat) => (
                    <SelectItem 
                      key={cat.category} 
                      value={cat.category}
                      disabled={cat.imageCount === 0}
                    >
                      {cat.category} {cat.imageCount > 0 ? `(${cat.imageCount})` : '(no images)'}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <Separator />

            <ScrollArea className="h-[calc(100vh-280px)]">
              {catalogueItems.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-48 text-muted-foreground">
                  <ImageIcon className="h-12 w-12 mb-4 opacity-50" />
                  <p className="text-sm">No catalogue items with images found</p>
                  <p className="text-xs mt-1">
                    {selectedCategory !== 'all' 
                      ? 'Try selecting "All Categories" or a category with items' 
                      : 'Add images to catalogue items to use them as references'
                    }
                  </p>
                  {selectedCategory !== 'all' && (
                    <Button 
                      variant="outline" 
                      size="sm" 
                      className="mt-3"
                      onClick={() => setSelectedCategory('all')}
                      data-testid="button-show-all-categories"
                    >
                      Show All Categories
                    </Button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 pr-4">
                  {catalogueItems.map((item) => {
                    const imageUrl = getCatalogueItemImageUrl(item);
                    const isSelected = referenceItems.some(r => r.id === item.id);
                    
                    return (
                      <div
                        key={item.id}
                        className={`relative rounded-lg border overflow-hidden cursor-pointer transition-all ${
                          isSelected 
                            ? 'ring-2 ring-primary opacity-60' 
                            : 'hover-elevate'
                        }`}
                        onClick={() => !isSelected && addCatalogueItemAsReference(item)}
                        data-testid={`catalogue-item-${item.id}`}
                      >
                        {imageUrl && (
                          <img
                            src={imageUrl}
                            alt={item.subcategory}
                            className="w-full h-24 object-cover"
                          />
                        )}
                        <div className="p-2 bg-background">
                          <p className="text-sm font-medium truncate">
                            {item.subcategory}
                          </p>
                          <p className="text-xs text-muted-foreground truncate">
                            {item.vendorBrand || item.mainCategory}
                          </p>
                          {item.aiPromptHints && (
                            <p className="text-xs text-primary truncate mt-1">
                              {item.aiPromptHints}
                            </p>
                          )}
                        </div>
                        {isSelected && (
                          <div className="absolute top-2 right-2 bg-primary text-primary-foreground rounded-full p-1">
                            <Check className="h-3 w-3" />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </ScrollArea>

            <div className="pt-2 border-t">
              <p className="text-xs text-muted-foreground">
                Selected: {referenceItems.length}/3 items. Click an item to add it as a reference.
              </p>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <AssetPicker
        open={showAssetPickerForSourceImage}
        onOpenChange={setShowAssetPickerForSourceImage}
        onSelect={handleAssetPickerSelectForSourceImage}
        title="Select Source Image"
        description="Choose a saved asset (e.g. a SketchUp render) to use as the source image for AI rendering"
      />

      <AssetPicker
        open={showAssetPicker}
        onOpenChange={setShowAssetPicker}
        onSelect={handleAssetPickerSelect}
        title="Select Reference Asset"
        description="Choose an asset from your saved collection, catalogue, or upload a new file"
      />

      <AssetPicker
        open={showAssetPickerForMaterials}
        onOpenChange={setShowAssetPickerForMaterials}
        onSelect={handleAssetPickerSelectForMaterials}
        title="Select Reference Material"
        description="Choose furniture, finishes, or materials from your saved assets"
      />

    </div>
  );
}
