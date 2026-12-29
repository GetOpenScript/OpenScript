import {
  createIcons,
  Terminal,
  Code,
  Plus,
  Trash2,
  Pencil,
  Key,
  AlertTriangle,
  Check,
  Copy,
  Eye,
  EyeOff,
  FileCode,
  Play,
  ExternalLink,
  RotateCcw,
  Sliders,
  Info,
  ArrowLeft,
  Package,
  Store
} from 'lucide';

const icons = {
  Terminal,
  Code,
  Plus,
  Trash2,
  Pencil,
  Key,
  AlertTriangle,
  Check,
  Copy,
  Eye,
  EyeOff,
  FileCode,
  Play,
  ExternalLink,
  RotateCcw,
  Sliders,
  Info,
  ArrowLeft,
  Package,
  Store
};

export const renderIcons = () => createIcons({ icons });

export const icon = (name, cls = 'w-3.5 h-3.5') => 
  `<i data-lucide="${name.replace(/\B[A-Z]/g, '-$&').toLowerCase()}" class="${cls} inline-block align-middle"></i>`;
