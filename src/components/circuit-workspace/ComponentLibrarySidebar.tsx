import React, { useState, useMemo, useRef, useEffect } from 'react';
import { 
  Search, ChevronDown, ChevronRight, ChevronLeft,
  Cpu, Radio, Zap, Grid, BatteryCharging, X, Wifi
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { ComponentDefinition, WorkspaceCategory } from '../../types/circuitWorkspace';
import { COMPONENT_CATEGORIES, WORKSPACE_COMPONENTS } from './componentCatalog';
import { ComponentSvgRenderer } from './ComponentSvgRenderer';

// Pre-configured student quick-search suggestions

/**
 * Highlights matching search substrings inside text
 */
function highlightMatch(text: string, query: string) {
  if (!query.trim()) return text;
  const q = query.trim();
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  return parts.map((part, i) => 
    part.toLowerCase() === q.toLowerCase() ? (
      <mark key={i} className="bg-sky-500/30 text-sky-200 px-0.5 rounded font-bold">
        {part}
      </mark>
    ) : (
      part
    )
  );
}

interface ComponentLibrarySidebarProps {
  onAddComponent: (def: ComponentDefinition, customImage?: string) => void;
  onCollapse?: () => void;
}

const ComponentLibrarySidebarInner: React.FC<ComponentLibrarySidebarProps> = ({
  onAddComponent,
  onCollapse
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<WorkspaceCategory | 'all'>('all');
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Keyboard shortcut listener for quick search focus (Cmd+K, Ctrl+K, or '/')
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const allComponents = WORKSPACE_COMPONENTS;

  // Real-time filtered components by search query, pins, category, and tags
  const filteredComponents = useMemo(() => {
    return allComponents.filter(comp => {
      const matchesCategory =
        selectedCategory === 'all' ? true : comp.category === selectedCategory;

      const q = searchQuery.toLowerCase().trim();
      if (!q) return matchesCategory;

      // Extract sensor control labels
      const sensorCtrl = comp.defaultProperties?.sensorControl || comp.defaultProperties?.behavior?.sensorControl;
      const sensorLabel = sensorCtrl?.label?.toLowerCase() || '';

      // Category semantic alias match (e.g. searching 'sensor' matches all sensors)
      const isCategoryMatch = 
        (q === 'sensor' || q === 'sensors') && comp.category === 'sensors' ||
        (q === 'mcu' || q === 'microcontroller' || q === 'microcontrollers') && comp.category === 'microcontrollers' ||
        (q === 'output' || q === 'actuator' || q === 'actuators') && comp.category === 'output' ||
        (q === 'basic') && comp.category === 'basic' ||
        (q === 'power' || q === 'battery') && comp.category === 'power';

      const matchesQuery = 
        isCategoryMatch ||
        comp.name.toLowerCase().includes(q) ||
        comp.description.toLowerCase().includes(q) ||
        comp.category.toLowerCase().includes(q) ||
        comp.tags?.some(t => t.toLowerCase().includes(q)) ||
        comp.pins?.some(p => p.name.toLowerCase().includes(q) || p.label?.toLowerCase().includes(q)) ||
        sensorLabel.includes(q);

      return matchesCategory && matchesQuery;
    });
  }, [allComponents, searchQuery, selectedCategory]);

  const toggleCategory = (catId: string) => {
    setCollapsedCategories(prev => ({
      ...prev,
      [catId]: !prev[catId]
    }));
  };

  const getCategoryIcon = (category: WorkspaceCategory) => {
    switch (category) {
      case 'microcontrollers': return <Cpu className="w-4 h-4 text-sky-400" />;
      case 'sensors': return <Radio className="w-4 h-4 text-emerald-400" />;
      case 'output': return <Zap className="w-4 h-4 text-amber-400" />;
      case 'basic': return <Grid className="w-4 h-4 text-purple-400" />;
      case 'power': return <BatteryCharging className="w-4 h-4 text-rose-400" />;
      case 'wireless': return <Wifi className="w-4 h-4 text-cyan-400" />;
    }
  };

  return (
    <aside aria-label="Component library" className="w-80 bg-slate-900/95 border-r border-slate-800 flex flex-col h-full select-none shrink-0 z-20">
      {/* Search & Filter Header */}
      <div className="p-3.5 border-b border-slate-800 space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">Component Library</h2>
          <div className="flex items-center gap-1.5">
            {onCollapse && (
              <button aria-label="Hide Component Library (Press [)"
                onClick={onCollapse}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 border border-slate-800 transition-colors"
                title="Hide Component Library (Press [)"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Search Bar with Shortcut & Clear Button */}
        <div className="space-y-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input aria-label="Search Arduino, LED, Sensor, pin..."
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Arduino, LED, Sensor, pin..."
              className="w-full bg-slate-950/80 border border-slate-800 rounded-lg pl-8 pr-14 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-hidden focus:border-sky-500/80 focus:ring-2 focus:ring-sky-500/20 transition-all shadow-inner"
            />
            {searchQuery ? (
              <button aria-label="Clear search query (Esc)"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 p-0.5 rounded transition-colors"
                title="Clear search query (Esc)"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[9px] font-mono text-slate-500 bg-slate-900 px-1.5 py-0.5 rounded border border-slate-800 pointer-events-none select-none">
                ⌘K
              </span>
            )}
          </div>

          {/* Category filter chips: every category visible at once */}
          <div className="flex flex-wrap items-center gap-1 pb-1 text-[11px] pt-0.5">
            <button
              onClick={() => setSelectedCategory('all')} aria-pressed={selectedCategory === 'all'}
              className={cn(
                "px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors",
                selectedCategory === 'all'
                  ? "bg-slate-800 text-sky-400 border border-slate-700 shadow-sm font-semibold"
                  : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/50"
              )}
            >
              All ({allComponents.length})
            </button>
            {COMPONENT_CATEGORIES.map(cat => {
              const countInCat = allComponents.filter(c => c.category === cat.id).length;
              return (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCategory(cat.id)} aria-pressed={selectedCategory === cat.id}
                  className={cn(
                    "px-2.5 py-1 rounded-md font-medium whitespace-nowrap transition-colors",
                    selectedCategory === cat.id
                      ? "bg-slate-800 text-sky-400 border border-slate-700 shadow-sm font-semibold"
                      : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/50"
                  )}
                >
                  {({ microcontrollers: 'Microcontrollers', sensors: 'Sensors', output: 'Actuators', basic: 'Basic', power: 'Power', wireless: 'Wireless' } as Record<string, string>)[cat.id] || cat.name} ({countInCat})
                </button>
              );
            })}
          </div>

          {/* Real-time Result Count and Filter Reset Bar */}
          <div className="flex items-center justify-between text-[11px] text-slate-400 px-0.5 pt-0.5">
            <span>
              {searchQuery || selectedCategory !== 'all' ? (
                <>
                  Found <span className="text-sky-400 font-bold">{filteredComponents.length}</span> of {allComponents.length} components
                </>
              ) : (
                <span>{allComponents.length} electronic modules ready</span>
              )}
            </span>
            {(searchQuery || selectedCategory !== 'all') && (
              <button
                onClick={() => { setSearchQuery(''); setSelectedCategory('all'); }}
                className="text-sky-400 hover:text-sky-300 font-medium hover:underline text-[10px]"
              >
                Reset filters
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Component Library List (Categorized Accordion) */}
      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {COMPONENT_CATEGORIES.map(category => {
          const compsInCat = filteredComponents.filter(c => c.category === category.id);
          if (selectedCategory !== 'all' && selectedCategory !== category.id) return null;
          if (compsInCat.length === 0 && searchQuery) return null;

          // Auto-expand all categories when searching, otherwise respect user toggle
          const isCollapsed = searchQuery.trim() ? false : !!collapsedCategories[category.id];

          return (
            <div key={category.id} className="space-y-2">
              {/* Category Accordion Header */}
              <button
                onClick={() => toggleCategory(category.id)} aria-expanded={!isCollapsed}
                className="w-full flex items-center justify-between py-1 text-left group"
              >
                <div className="flex items-center gap-2">
                  {getCategoryIcon(category.id)}
                  <span className="text-xs font-bold text-slate-200 group-hover:text-white">
                    {category.name}
                  </span>
                  <span className="text-[10px] text-slate-500 font-mono">
                    ({compsInCat.length})
                  </span>
                </div>
                {isCollapsed ? (
                  <ChevronRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-300" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500 group-hover:text-slate-300" />
                )}
              </button>

              {/* Category Items Grid: simple square tiles, two per row, name only */}
              {!isCollapsed && (
                <div className="grid grid-cols-2 gap-2">
                  {compsInCat.map(comp => (
                    <button
                      key={comp.id}
                      type="button"
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('application/json', JSON.stringify({ defId: comp.id, name: comp.name }));
                        e.dataTransfer.effectAllowed = 'copy';
                      }}
                      onClick={() => onAddComponent(comp, comp.previewImage)}
                      title={comp.name} aria-label={`Add ${comp.name} to canvas`}
                      className="group flex aspect-square flex-col items-center justify-center gap-1.5 rounded-xl border border-slate-800/90 bg-slate-950/70 p-2 text-center shadow-sm transition-all hover:border-sky-500/50 hover:bg-slate-800/80 cursor-grab active:cursor-grabbing"
                    >
                      <div className="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden">
                        {comp.previewImage ? (
                          <img src={comp.previewImage} alt="" aria-hidden="true" className="max-h-full max-w-full object-contain" />
                        ) : (
                          <div className="scale-50 origin-center pointer-events-none">
                            <ComponentSvgRenderer
                              component={{
                                id: 'preview',
                                defId: comp.id,
                                name: comp.name,
                                category: comp.category,
                                x: 0,
                                y: 0,
                                rotation: 0,
                                properties: comp.defaultProperties
                              }}
                              definition={comp}
                            />
                          </div>
                        )}
                      </div>
                      <span className="w-full text-[11px] font-semibold leading-tight text-slate-200 group-hover:text-sky-300">
                        {highlightMatch(comp.name, searchQuery)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {/* Enhanced Educational Student Empty State */}
        {filteredComponents.length === 0 && (
          <div className="text-center py-10 px-4 text-slate-500 space-y-3 bg-slate-950/40 rounded-xl border border-slate-800/60 mx-1">
            <div className="w-10 h-10 mx-auto rounded-full bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-400">
              <Search className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-200">
                No components match "{searchQuery}"
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Try searching for general keywords or click below:
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-1.5 pt-1">
              {['Arduino', 'LED', 'Sensor', 'Resistor', 'Servo', 'Power'].map(preset => (
                <button
                  key={preset}
                  onClick={() => setSearchQuery(preset)}
                  className="text-[10px] px-2 py-1 rounded-md bg-slate-900 hover:bg-slate-800 text-sky-400 border border-slate-800 transition-colors flex items-center gap-1 font-medium"
                >
                  <Search className="w-2.5 h-2.5" />
                  <span>{preset}</span>
                </button>
              ))}
            </div>
            <div className="pt-2">
              <button
                onClick={() => { setSearchQuery(''); setSelectedCategory('all'); }}
                className="text-xs text-sky-400 hover:text-sky-300 font-semibold underline"
              >
                Reset all filters
              </button>
            </div>
          </div>
        )}
      </div>

    </aside>
  );
};

// Memoized: the simulation tick re-renders the workspace ~7x/second;
// the library (44 component tiles) must not re-render with it.
export const ComponentLibrarySidebar = React.memo(ComponentLibrarySidebarInner);
