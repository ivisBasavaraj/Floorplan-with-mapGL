import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { FontAwesomeIcon } from '../components/icons/FontAwesomeIcon';
import { useAuthStore } from '../store/authStore';
import { publicFloorPlanAPI, floorPlanAPI } from '../services/api';
import { getBrandLogo } from '../utils/brandLogos';
import { useCanvasStore } from '../store/canvasStore';
import { ViewMode2D } from '../components/preview/ViewMode2D';
import { ViewMode3D } from '../components/preview/ViewMode3D';
import MapView2D from '../components/preview/MapView2D';
import { FloorPlanViewer3D } from '../components/viewer/FloorPlanViewer3D';
import { ViewToggle } from '../components/viewer/ViewToggle';
import { UserBoothInfoPopup } from '../components/user/UserBoothInfoPopup';
import { UserSponsorHeader } from '../components/user/UserSponsorHeader';
// Note: ViewerControls and FloorNavigation removed as they depend on floorPlanViewerStore
// We have our own enhanced controls built into the component
import { BoothElement } from '../types/canvas';
import { generateSVGPlaceholder, PLACEHOLDER_CONFIGS } from '../utils/placeholderUtils';
import '../styles/FloorPlanViewer.css';

interface FloorPlan {
  id: string;
  name: string;
  description?: string;
  created: string;
  last_modified: string;
  status: string;
  state?: any;
  booth_details?: any[];
  stats?: {
    total_booths: number;
    sold: number;
    available: number;
    reserved: number;
  };
}

interface Company {
  id: string;
  name: string;
  booth_number: string;
  floor: number;
  status: 'available' | 'sold' | 'reserved';
  category: string;
  description?: string;
  logo?: string;
  featured: boolean;
  contact?: {
    phone?: string;
    email?: string;
    website?: string;
  };
  website?: string;
}

interface SponsorLogo {
  id: string;
  name: string;
  logo: string;
  website?: string;
}

export const EnhancedUserFloorPlanViewer: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  
  // State management
  const [floorPlans, setFloorPlans] = useState<FloorPlan[]>([]);
  const [selectedFloorPlan, setSelectedFloorPlan] = useState<FloorPlan | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [sponsors, setSponsors] = useState<SponsorLogo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'2d' | '3d' | 'map'>('2d');
  const [selectedFloor, setSelectedFloor] = useState(1);
  const [searchTerm, setSearchTerm] = useState('');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [selectedBooth, setSelectedBooth] = useState<BoothElement | null>(null);
  const [isMobile, setIsMobile] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);

  // Canvas store
  const { 
    elements, 
    loadFloorPlan, 
    setViewerMode,
    resetCanvas 
  } = useCanvasStore();

  // Mobile detection
  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 768);
      if (window.innerWidth < 768) {
        setSidebarCollapsed(true);
      }
    };
    
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Get initial view mode from URL params
  useEffect(() => {
    const mode = searchParams.get('mode');
    if (mode === '2d' || mode === '3d' || mode === 'map') {
      setViewMode(mode);
    }
  }, [searchParams]);

  // Update URL when view mode changes
  useEffect(() => {
    if (selectedFloorPlan) {
      setSearchParams({ mode: viewMode });
    }
  }, [viewMode, selectedFloorPlan, setSearchParams]);

  // Set viewer mode when component mounts
  useEffect(() => {
    setViewerMode(viewMode);
    return () => setViewerMode('editor');
  }, [viewMode, setViewerMode]);

  useEffect(() => {
    loadFloorPlans();
    loadSponsorsFromBackend();
  }, [user]); // Reload when user authentication changes

  // Load companies after elements are loaded
  useEffect(() => {
    if (elements.length > 0) {
      loadCompaniesFromBackend();
    }
  }, [elements]);
  
  // Listen for CSV data updates
  useEffect(() => {
    const handleBoothDataLoaded = () => {
      console.log('Booth data loaded event received, refreshing companies...');
      refreshCompanies();
    };
    
    window.addEventListener('booth-data-loaded', handleBoothDataLoaded);
    return () => window.removeEventListener('booth-data-loaded', handleBoothDataLoaded);
  }, [elements]);
  
  // Also listen for storage changes in case CSV is uploaded in another tab
  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'boothData' && elements.length > 0) {
        console.log('Storage change detected for boothData, refreshing companies...');
        refreshCompanies();
      }
    };
    
    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, [elements]);
  
  // Initial load of companies from CSV if available
  useEffect(() => {
    if (elements.length > 0) {
      const storedBoothData = localStorage.getItem('boothData');
      if (storedBoothData) {
        console.log('Found existing CSV data on mount, loading companies...');
        refreshCompanies();
      }
    }
  }, [elements]);

  // Load specific floor plan if ID is provided
  useEffect(() => {
    if (id && floorPlans.length > 0) {
      const plan = floorPlans.find(fp => fp.id === id);
      if (plan) {
        loadFloorPlanDetails(plan);
      }
    }
  }, [id, floorPlans]);

  // Filter companies based on search term and floor
  const filteredCompanies = useMemo(() => {
    return companies.filter(company => {
      const matchesSearch = searchTerm === '' || 
        company.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        company.booth_number.toLowerCase().includes(searchTerm.toLowerCase()) ||
        company.category.toLowerCase().includes(searchTerm.toLowerCase());
      
      const matchesFloor = company.floor === selectedFloor;
      
      return matchesSearch && matchesFloor;
    }).sort((a, b) => {
      // Featured companies first
      if (a.featured && !b.featured) return -1;
      if (!a.featured && b.featured) return 1;
      return a.name.localeCompare(b.name);
    });
  }, [companies, searchTerm, selectedFloor]);

  const loadCompaniesFromBackend = async () => {
    try {
      // Try to load companies from backend API
      const result = await publicFloorPlanAPI.getPublicCompanies();
      if (result.success && result.data.companies) {
        setCompanies(result.data.companies);
        return;
      }
    } catch (error) {
      console.log('Backend companies not available, using booth data from floor plan');
    }
    
    // Fallback: Extract company data from booth elements in the floor plan
    loadCompaniesFromFloorPlan();
  };
  
  // Force refresh companies when CSV data changes
  const refreshCompanies = () => {
    if (elements.length > 0) {
      loadCompaniesFromFloorPlan();
    }
  };

  const loadCompaniesFromFloorPlan = () => {
    // Extract booth information from canvas elements first
    const boothElements = elements.filter(el => el.type === 'booth') as BoothElement[];
    
    // Try to get CSV data from localStorage
    const storedBoothData = localStorage.getItem('boothData');
    let csvData: Record<string, any> = {};
    
    if (storedBoothData) {
      try {
        csvData = JSON.parse(storedBoothData);
        console.log('Found CSV booth data:', csvData);
        console.log('Available booth numbers in floor plan:', boothElements.map(b => b.number));
        console.log('Available CSV booth keys:', Object.keys(csvData));
      } catch (error) {
        console.error('Error parsing stored booth data:', error);
      }
    }
    
    const companiesFromBooths: Company[] = boothElements.map((booth, index) => {
      // Check if we have CSV data for this booth - try both exact match and with 'B' prefix
      let csvBoothData = csvData[booth.number];
      if (!csvBoothData && booth.number.startsWith('B')) {
        // Try without 'B' prefix
        csvBoothData = csvData[booth.number.substring(1)];
      }
      if (!csvBoothData && !booth.number.startsWith('B')) {
        // Try with 'B' prefix
        csvBoothData = csvData['B' + booth.number];
      }
      
      console.log(`Booth ${booth.number}: CSV data found:`, !!csvBoothData, csvBoothData);
      
      if (csvBoothData) {
        // Use CSV data - extract website from otherDetails
        const websiteMatch = csvBoothData.otherDetails?.match(/Website: ([^|]+)/);
        const website = websiteMatch ? websiteMatch[1].trim() : null;
        
        return {
          id: booth.id,
          name: csvBoothData.boothName || csvBoothData.owner || `Company ${booth.number}`,
          booth_number: booth.number,
          floor: 1,
          category: 'Exhibition',
          featured: false,
          status: 'sold' as const,
          logo: generateSVGPlaceholder({ 
            ...PLACEHOLDER_CONFIGS.company, 
            backgroundColor: '#007bff',
            text: (csvBoothData.boothName || csvBoothData.owner || booth.number).charAt(0)
          }),
          description: csvBoothData.otherDetails?.split('|')[0]?.trim() || `${csvBoothData.boothName || csvBoothData.owner} - Exhibition participant`,
          contact: {
            email: `info@${(csvBoothData.boothName || csvBoothData.owner || 'company').toLowerCase().replace(/\s+/g, '')}.com`,
            website: website || `https://${(csvBoothData.boothName || csvBoothData.owner || 'company').toLowerCase().replace(/\s+/g, '')}.com`,
            phone: `+1 (555) ${String(Math.floor(Math.random() * 900) + 100)}-${String(Math.floor(Math.random() * 9000) + 1000)}`
          }
        };
      } else {
        // Fallback to mock data only if no CSV data exists at all
        if (Object.keys(csvData).length === 0) {
          const categories = ['Technology', 'Healthcare', 'Finance', 'Education', 'Energy', 'Marketing', 'Manufacturing', 'Retail'];
          const category = categories[index % categories.length];
          
          const companyNames = [
            'TechCorp Solutions', 'Green Energy Inc', 'Digital Marketing Pro', 'Healthcare Innovations',
            'Financial Services Group', 'Education Tech', 'Smart Manufacturing', 'Retail Excellence',
            'Data Analytics Pro', 'Cloud Solutions Inc', 'AI Innovations', 'Cyber Security Corp',
            'Mobile Tech Solutions', 'E-commerce Platform', 'Business Intelligence', 'Software Development Co'
          ];
          
          const name = companyNames[index % companyNames.length] || `Company ${booth.number}`;
          const featured = index < 4;
          const statuses: ('available' | 'sold' | 'reserved')[] = ['sold', 'reserved', 'available'];
          const status = statuses[index % 3];
          
          return {
            id: booth.id,
            name,
            booth_number: booth.number,
            floor: 1,
            category,
            featured,
            status,
            logo: generateSVGPlaceholder({ 
              ...PLACEHOLDER_CONFIGS.company, 
              backgroundColor: status === 'sold' ? '#007bff' : status === 'reserved' ? '#28a745' : '#6c757d',
              text: name.charAt(0)
            }),
            description: `${name} - Leading provider of ${category.toLowerCase()} solutions`,
            contact: {
              email: `info@${name.toLowerCase().replace(/\s+/g, '')}.com`,
              website: `https://${name.toLowerCase().replace(/\s+/g, '')}.com`,
              phone: `+1 (555) ${String(Math.floor(Math.random() * 900) + 100)}-${String(Math.floor(Math.random() * 9000) + 1000)}`
            }
          };
        } else {
          // If CSV data exists but this booth isn't in it, show as available
          return {
            id: booth.id,
            name: `Booth ${booth.number}`,
            booth_number: booth.number,
            floor: 1,
            category: 'Available',
            featured: false,
            status: 'available' as const,
            logo: generateSVGPlaceholder({ 
              ...PLACEHOLDER_CONFIGS.company, 
              backgroundColor: '#6c757d',
              text: booth.number
            }),
            description: `Booth ${booth.number} - Available for booking`,
            contact: {
              email: 'info@available.com',
              website: 'https://available.com',
              phone: '+1 (555) 000-0000'
            }
          };
        }
      }
    });
    
    setCompanies(companiesFromBooths);
  };

  const loadSponsorsFromBackend = async () => {
    try {
      // Try to load sponsors from backend API
      const result = await publicFloorPlanAPI.getPublicSponsors();
      if (result.success && result.data.sponsors) {
        setSponsors(result.data.sponsors);
        return;
      }
    } catch (error) {
      console.log('Backend sponsors not available, using sample data');
    }
    
    // Fallback: Sample sponsors data with professional brand logos
    const sampleSponsors: SponsorLogo[] = [
      { 
        id: '1', 
        name: 'Microsoft', 
        logo: getBrandLogo('Microsoft'), 
        website: 'https://microsoft.com' 
      },
      { 
        id: '2', 
        name: 'Google', 
        logo: getBrandLogo('Google'), 
        website: 'https://google.com' 
      },
      { 
        id: '3', 
        name: 'Apple', 
        logo: getBrandLogo('Apple'), 
        website: 'https://apple.com' 
      },
      { 
        id: '4', 
        name: 'Mohawk', 
        logo: getBrandLogo('Mohawk'), 
        website: 'https://mohawkflooring.com' 
      },
      { 
        id: '5', 
        name: 'GreenLeaf Interiors', 
        logo: getBrandLogo('GreenLeaf'), 
        website: 'https://greenleafinteriors.com' 
      },
      { 
        id: '6', 
        name: 'Shaw', 
        logo: getBrandLogo('Shaw'), 
        website: 'https://shawfloors.com' 
      },
      { 
        id: '7', 
        name: 'Armstrong', 
        logo: getBrandLogo('Armstrong'), 
        website: 'https://armstrong.com' 
      },
      { 
        id: '8', 
        name: 'Mannington', 
        logo: getBrandLogo('Mannington'), 
        website: 'https://mannington.com' 
      },
      { 
        id: '9', 
        name: 'Design Studio', 
        logo: getBrandLogo('DesignStudio'), 
        website: 'https://designstudio.com' 
      },
      { 
        id: '10', 
        name: 'BuildTech', 
        logo: getBrandLogo('BuildTech'), 
        website: 'https://buildtech.com' 
      },
      { 
        id: '11', 
        name: 'FloorMaster', 
        logo: getBrandLogo('FloorMaster'), 
        website: 'https://floormaster.com' 
      }
    ];
    

    
    setSponsors(sampleSponsors);
  };

  const loadFloorPlans = async () => {
    try {
      setLoading(true);
      setError(null);
      
      // Use authenticated API if user is logged in, otherwise use public API
      const result = user 
        ? await floorPlanAPI.getFloorPlans()
        : await publicFloorPlanAPI.getPublicFloorPlans();
      
      if (result.success) {
        const plans = result.data.floorplans || [];
        console.log('Viewer: Loaded floor plans:', plans.map(fp => ({ id: fp.id, name: fp.name, status: fp.status })));
        setFloorPlans(plans);
        
        // If no specific ID, select the first plan
        if (!id && plans.length > 0) {
          loadFloorPlanDetails(plans[0]);
        }
      } else {
        setError(result.data.message || 'Failed to load floor plans');
      }
    } catch (error) {
      console.error('Failed to load floor plans:', error);
      setError('Failed to connect to server');
    } finally {
      setLoading(false);
    }
  };

  const loadFloorPlanDetails = async (plan: FloorPlan) => {
    try {
      setSelectedFloorPlan(plan);
      
      // Load detailed floor plan data using appropriate API
      const result = user 
        ? await floorPlanAPI.getFloorPlan(plan.id)
        : await publicFloorPlanAPI.getPublicFloorPlan(plan.id);
      
      if (result.success && result.data.floorplan) {
        const detailedPlan = result.data.floorplan;
        console.log('Viewer: Loading floor plan details for:', plan.name, 'ID:', plan.id);
        
        // Load the floor plan state into canvas store
        if (detailedPlan.state) {
          console.log('Loading floor plan state:', detailedPlan.state);
          loadFloorPlan(detailedPlan.state);
          
          // Debug: Check if there are any image elements
          const imageElements = detailedPlan.state.elements?.filter((el: any) => el.type === 'image') || [];
          console.log('Image elements found:', imageElements.length, imageElements);
        } else {
          console.log('No floor plan state found, resetting canvas');
          resetCanvas();
        }
      } else {
        console.error('Failed to load floor plan details:', result.data?.message);
      }
    } catch (error) {
      console.error('Failed to load floor plan details:', error);
    }
  };

  const handleBoothClick = (boothId: string) => {
    const booth = elements.find(
      (element) => element.id === boothId && element.type === 'booth'
    ) as BoothElement | undefined;
    
    if (booth) {
      setSelectedBooth(booth);
    }
  };

  const closeBoothInfo = () => {
    setSelectedBooth(null);
  };

  const handleLogout = () => {
    logout();
    navigate('/');
    setShowUserMenu(false);
  };

  const handleCompanyClick = (company: Company) => {
    // Find the booth element that matches this company
    const boothElement = elements.find(
      (element) => element.type === 'booth' && 
      (element as BoothElement).number === company.booth_number
    ) as BoothElement | undefined;
    
    if (boothElement) {
      setSelectedBooth(boothElement);
    }
  };

  const highlightSearchTerm = (text: string, searchTerm: string) => {
    if (!searchTerm) return text;
    
    const regex = new RegExp(`(${searchTerm})`, 'gi');
    const parts = text.split(regex);
    
    return parts.map((part, index) => 
      regex.test(part) ? (
        <span key={index} className="bg-yellow-200 text-yellow-800 px-1 rounded">
          {part}
        </span>
      ) : part
    );
  };

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (selectedBooth) {
          closeBoothInfo();
        } else if (!sidebarCollapsed) {
          setSidebarCollapsed(true);
        }
      }
      if (event.key === 'Tab') {
        setSidebarCollapsed(!sidebarCollapsed);
        event.preventDefault();
      }
      if (event.key === '1' && event.ctrlKey) {
        setViewMode('2d');
        event.preventDefault();
      }
      if (event.key === '2' && event.ctrlKey) {
        setViewMode('3d');
        event.preventDefault();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [sidebarCollapsed, selectedBooth]);

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p className="text-gray-600">Loading floor plans...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <FontAwesomeIcon icon="fas fa-exclamation-triangle" size={48} className="text-red-500 mb-4" />
          <h1 className="text-2xl font-bold text-gray-900 mb-2">Error</h1>
          <p className="text-gray-600 mb-4">{error}</p>
          <button 
            onClick={loadFloorPlans}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-md"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  if (floorPlans.length === 0) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center max-w-md mx-auto">
          <FontAwesomeIcon icon="fas fa-map" size={64} className="text-gray-300 mb-4" />
          <h3 className="text-lg font-medium text-gray-900 mb-2">No Floor Plans Available</h3>
          <p className="text-gray-600 mb-4">There are currently no published floor plans to view.</p>
          <button 
            onClick={loadFloorPlans}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-md"
          >
            Refresh
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen bg-gray-50 flex flex-col floor-plan-viewer professional-floor-plan">
      {/* Enhanced Sponsor Header */}
      <UserSponsorHeader sponsors={sponsors} />
      
      {/* User Menu - Only show if user is logged in */}
      {user && (
        <div className="absolute top-4 right-4 z-50">
          <div className="relative">
            <button
              onClick={() => setShowUserMenu(!showUserMenu)}
              className="flex items-center space-x-2 px-3 py-2 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg shadow-sm transition-colors duration-200"
            >
              <div className="w-6 h-6 bg-blue-100 rounded-full flex items-center justify-center">
                <span className="text-blue-600 font-semibold text-xs">
                  {user.name?.charAt(0)?.toUpperCase() || 'U'}
                </span>
              </div>
              <span className="text-sm font-medium text-gray-700">{user.name || 'User'}</span>
              <FontAwesomeIcon 
                icon="fas fa-chevron-down" 
                size={12} 
                className={`text-gray-400 transition-transform duration-200 ${showUserMenu ? 'rotate-180' : ''}`} 
              />
            </button>

            {/* Dropdown Menu */}
            {showUserMenu && (
              <div className="absolute top-full right-0 mt-1 w-48 bg-white rounded-lg shadow-lg border border-gray-200 z-50">
                {/* User Info */}
                <div className="px-4 py-3 border-b border-gray-100 bg-gray-50 rounded-t-lg">
                  <p className="text-sm font-medium text-gray-900">{user.name || 'User'}</p>
                  <p className="text-xs text-gray-500 capitalize">{user.role || 'user'}</p>
                </div>

                {/* Menu Items */}
                <div className="py-1">
                  {user.role === 'admin' && (
                    <button
                      onClick={() => {
                        navigate('/dashboard');
                        setShowUserMenu(false);
                      }}
                      className="w-full text-left px-4 py-2 hover:bg-gray-50 transition-colors duration-150 group"
                    >
                      <div className="flex items-center space-x-3">
                        <FontAwesomeIcon icon="fas fa-home" size={14} className="text-gray-400 group-hover:text-blue-600" />
                        <span className="text-sm text-gray-900 group-hover:text-blue-600">Dashboard</span>
                      </div>
                    </button>
                  )}
                  
                  <button
                    onClick={() => {
                      navigate('/floor-plans');
                      setShowUserMenu(false);
                    }}
                    className="w-full text-left px-4 py-2 hover:bg-gray-50 transition-colors duration-150 group"
                  >
                    <div className="flex items-center space-x-3">
                      <FontAwesomeIcon icon="fas fa-map" size={14} className="text-gray-400 group-hover:text-blue-600" />
                      <span className="text-sm text-gray-900 group-hover:text-blue-600">Floor Plans</span>
                    </div>
                  </button>
                </div>

                {/* Separator */}
                <div className="border-t border-gray-100"></div>

                {/* Logout */}
                <div className="py-1">
                  <button
                    onClick={handleLogout}
                    className="w-full text-left px-4 py-2 hover:bg-red-50 transition-colors duration-150 group"
                  >
                    <div className="flex items-center space-x-3">
                      <FontAwesomeIcon icon="fas fa-sign-out-alt" size={14} className="text-gray-400 group-hover:text-red-600" />
                      <span className="text-sm text-gray-900 group-hover:text-red-600">Sign Out</span>
                    </div>
                  </button>
                </div>
              </div>
            )}

            {/* Overlay to close menu when clicking outside */}
            {showUserMenu && (
              <div
                className="fixed inset-0 z-40"
                onClick={() => setShowUserMenu(false)}
              />
            )}
          </div>
        </div>
      )}
      
      {/* Main Content Area */}
      <div className="flex flex-1 overflow-hidden">
        {/* Enhanced Left Sidebar - Company Listings */}
        <div className={`sidebar transition-all duration-300 ${
          sidebarCollapsed ? 'w-0 overflow-hidden' : 'w-80'
        }`}>
          <div className="h-full flex flex-col">
            {/* Professional Search Header */}
            <div className="sidebar-header">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="sidebar-title">Exhibitors Directory</h2>
                  <p className="sidebar-subtitle">
                    {filteredCompanies.length} companies on Floor {selectedFloor}
                  </p>
                </div>
                <button
                  onClick={() => setSidebarCollapsed(true)}
                  className="glass-button p-2 rounded-lg transition-colors"
                  title="Close sidebar"
                >
                  <FontAwesomeIcon icon="fas fa-times" size={16} />
                </button>
              </div>
              
              <div className="search-container">
                <div className="relative flex items-center">
                  <div className="absolute left-4 flex items-center">
                    <FontAwesomeIcon icon="fas fa-search" size={14} className="search-icon" />
                  </div>
                  <input
                    type="text"
                    placeholder="Search company, booth or category..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="search-input w-full pl-12 pr-12 py-3 rounded-lg"
                  />
                  {searchTerm && (
                    <button
                      onClick={() => setSearchTerm('')}
                      className="absolute right-4 glass-button p-1 rounded transition-colors"
                      title="Clear search"
                    >
                      <FontAwesomeIcon icon="fas fa-times" size={14} />
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Enhanced Company List */}
            <div className="flex-1 overflow-y-auto custom-scrollbar" style={{ background: '#f8fafc' }}>
              <div className="p-4 space-y-2">
                {filteredCompanies.map((company) => (
                  <div
                    key={company.id}
                    className={`company-card interactive-element ${
                      company.featured ? 'ring-2 ring-blue-500 ring-opacity-20' : ''
                    }`}
                    onClick={() => handleCompanyClick(company)}
                  >
                    <div className="flex items-center space-x-3">
                      {/* Company Logo */}
                      <div className="flex-shrink-0">
                        <div className={`company-avatar ${company.featured ? 'featured' : ''}`}>
                          <img
                            src={company.logo}
                            alt={company.name}
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                              e.currentTarget.nextElementSibling?.classList.remove('hidden');
                            }}
                          />
                          <span className={company.logo ? 'hidden' : ''}>
                            {company.name.charAt(0).toUpperCase()}
                          </span>
                        </div>
                      </div>

                      {/* Company Info */}
                      <div className="flex-1 min-w-0">
                        <h3 className="company-name truncate mb-1">
                          {searchTerm ? (
                            <span dangerouslySetInnerHTML={{
                              __html: company.name.replace(
                                new RegExp(`(${searchTerm})`, 'gi'),
                                '<span class="search-highlight">$1</span>'
                              )
                            }} />
                          ) : (
                            company.name
                          )}
                        </h3>
                        <div className="flex items-center space-x-3 mb-2">
                          <span className="booth-number">
                            Stand {searchTerm ? (
                              <span dangerouslySetInnerHTML={{
                                __html: company.booth_number.replace(
                                  new RegExp(`(${searchTerm})`, 'gi'),
                                  '<span class="search-highlight">$1</span>'
                                )
                              }} />
                            ) : (
                              company.booth_number
                            )}
                          </span>
                          <span className="text-xs text-gray-400">•</span>
                          <span className="text-xs text-gray-500 font-medium">
                            Level {company.floor}
                          </span>
                        </div>
                        <div className="flex items-center space-x-2 flex-wrap">
                          <span className={`status-badge ${
                            company.status === 'sold' ? 'occupied' :
                            company.status === 'reserved' ? 'reserved' :
                            'available'
                          }`}>
                            {company.status === 'sold' ? 'Ocupado' : 
                             company.status === 'reserved' ? 'Reservado' : 'Disponible'}
                          </span>
                          <span className="text-xs text-gray-500 bg-gray-100 px-2 py-1 rounded-full font-medium">
                            {company.category}
                          </span>
                          {company.featured && (
                            <span className="status-badge featured">
                              Destacado
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Main Canvas Area */}
        <div className="flex-1 relative canvas-area">
          {/* Sidebar Toggle Button */}
          {sidebarCollapsed && (
            <button
              onClick={() => setSidebarCollapsed(false)}
              className="absolute top-6 left-6 z-20 glass-button p-3 rounded-lg transition-all duration-200"
              title="Open sidebar"
            >
              <FontAwesomeIcon icon="fas fa-bars" size={16} className="text-gray-600" />
            </button>
          )}

          {/* Enhanced View Mode Toggle */}
          <div className="absolute top-6 right-6 z-20">
            <div className="flex space-x-2">
              {/* 2D/3D Toggle */}
              <ViewToggle
                currentView={viewMode === '2d' || viewMode === 'map' ? '2d' : '3d'}
                onViewChange={(view) => setViewMode(view)}
              />
              
              {/* Map Toggle (only show in 2D mode) */}
              {(viewMode === '2d' || viewMode === 'map') && (
                <button
                  onClick={() => setViewMode(viewMode === 'map' ? '2d' : 'map')}
                  className={`px-4 py-3 rounded-lg shadow-lg border transition-all duration-200 ${
                    viewMode === 'map'
                      ? 'bg-green-600 text-white border-green-600'
                      : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                  }`}
                  title="Toggle Map View"
                >
                  <FontAwesomeIcon icon="fas fa-globe" size={16} className="mr-2" />
                  <span className="font-medium">Map</span>
                </button>
              )}
            </div>
          </div>

          {/* Floor Plan Canvas / Map */}
          <div className="h-full">
            {selectedFloorPlan ? (
              <>
                {viewMode === '2d' ? (
                  <ViewMode2D 
                    onBoothClick={handleBoothClick} 
                    selectedBoothId={selectedBooth?.id}
                  />
                ) : viewMode === 'map' ? (
                  // OSM + Canvas overlay
                  //@ts-ignore - MapView2D is TSX in preview folder
                  <MapView2D />
                ) : viewMode === '3d' ? (
                  <div className="h-full">
                    <FloorPlanViewer3D 
                      onBoothClick={handleBoothClick} 
                      selectedBoothId={selectedBooth?.id}
                    />
                  </div>
                ) : null}
                
                {/* Booth info popup */}
                {selectedBooth && (
                  <UserBoothInfoPopup 
                    booth={selectedBooth} 
                    company={companies.find(c => c.booth_number === selectedBooth.number)}
                    onClose={closeBoothInfo} 
                  />
                )}
              </>
            ) : (
              <div className="flex items-center justify-center h-full glass-panel m-6 rounded-2xl">
                <div className="text-center">
                  <div className="animate-spin rounded-full h-16 w-16 border-b-4 border-purple-500 mx-auto mb-6"></div>
                  <p className="text-gray-700 font-medium">Loading floor plan...</p>
                </div>
              </div>
            )}
          </div>
        </div>


      </div>
    </div>
  );
};