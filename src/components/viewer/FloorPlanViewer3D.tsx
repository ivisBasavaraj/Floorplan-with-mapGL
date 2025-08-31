import React, { useRef, useEffect, useState } from 'react';
import * as THREE from 'three';
import { useCanvasStore } from '../../store/canvasStore';
import { BoothElement, AnyCanvasElement } from '../../types/canvas';

interface FloorPlanViewer3DProps {
  onBoothClick?: (boothId: string) => void;
  selectedBoothId?: string;
}

export const FloorPlanViewer3D: React.FC<FloorPlanViewer3DProps> = ({
  onBoothClick,
  selectedBoothId
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene>();
  const rendererRef = useRef<THREE.WebGLRenderer>();
  const cameraRef = useRef<THREE.PerspectiveCamera>();
  const controlsRef = useRef<any>();
  const frameRef = useRef<number>();
  const [isLoading, setIsLoading] = useState(true);

  const { elements, backgroundImage } = useCanvasStore();

  useEffect(() => {
    if (!mountRef.current) return;

    initThreeJS();
    createScene();
    animate();

    return () => {
      cleanup();
    };
  }, []);

  useEffect(() => {
    if (sceneRef.current) {
      updateScene();
    }
  }, [elements, selectedBoothId]);

  const initThreeJS = () => {
    if (!mountRef.current) return;

    const width = mountRef.current.clientWidth;
    const height = mountRef.current.clientHeight;

    // Scene
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf0f0f0);
    sceneRef.current = scene;

    // Camera
    const camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 1000);
    camera.position.set(0, 50, 50);
    camera.lookAt(0, 0, 0);
    cameraRef.current = camera;

    // Renderer
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    rendererRef.current = renderer;

    mountRef.current.appendChild(renderer.domElement);

    // Lighting
    const ambientLight = new THREE.AmbientLight(0x404040, 0.6);
    scene.add(ambientLight);

    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
    directionalLight.position.set(50, 100, 50);
    directionalLight.castShadow = true;
    directionalLight.shadow.mapSize.width = 2048;
    directionalLight.shadow.mapSize.height = 2048;
    scene.add(directionalLight);

    // Controls (basic orbit controls simulation)
    setupControls();

    // Handle resize
    const handleResize = () => {
      if (!mountRef.current || !camera || !renderer) return;
      
      const width = mountRef.current.clientWidth;
      const height = mountRef.current.clientHeight;
      
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    };

    window.addEventListener('resize', handleResize);
    
    setIsLoading(false);
  };

  const setupControls = () => {
    if (!rendererRef.current || !cameraRef.current) return;

    let isMouseDown = false;
    let mouseX = 0;
    let mouseY = 0;
    let targetX = 0;
    let targetY = 0;

    const onMouseDown = (event: MouseEvent) => {
      isMouseDown = true;
      mouseX = event.clientX;
      mouseY = event.clientY;
    };

    const onMouseUp = () => {
      isMouseDown = false;
    };

    const onMouseMove = (event: MouseEvent) => {
      if (!isMouseDown || !cameraRef.current) return;

      const deltaX = event.clientX - mouseX;
      const deltaY = event.clientY - mouseY;

      targetX += deltaX * 0.01;
      targetY += deltaY * 0.01;

      // Limit vertical rotation
      targetY = Math.max(-Math.PI / 3, Math.min(Math.PI / 3, targetY));

      mouseX = event.clientX;
      mouseY = event.clientY;
    };

    const onWheel = (event: WheelEvent) => {
      if (!cameraRef.current) return;
      
      const camera = cameraRef.current;
      const distance = camera.position.length();
      const newDistance = Math.max(10, Math.min(200, distance + event.deltaY * 0.1));
      
      camera.position.normalize().multiplyScalar(newDistance);
    };

    const canvas = rendererRef.current.domElement;
    canvas.addEventListener('mousedown', onMouseDown);
    canvas.addEventListener('mouseup', onMouseUp);
    canvas.addEventListener('mousemove', onMouseMove);
    canvas.addEventListener('wheel', onWheel);

    controlsRef.current = {
      update: () => {
        if (!cameraRef.current) return;
        
        const camera = cameraRef.current;
        const distance = camera.position.length();
        
        camera.position.x = Math.cos(targetX) * Math.cos(targetY) * distance;
        camera.position.y = Math.sin(targetY) * distance;
        camera.position.z = Math.sin(targetX) * Math.cos(targetY) * distance;
        
        camera.lookAt(0, 0, 0);
      }
    };
  };

  const createScene = () => {
    if (!sceneRef.current) return;

    const scene = sceneRef.current;

    // Create floor
    const floorGeometry = new THREE.PlaneGeometry(200, 200);
    const floorMaterial = new THREE.MeshLambertMaterial({ 
      color: 0xffffff,
      transparent: true,
      opacity: 0.8
    });
    const floor = new THREE.Mesh(floorGeometry, floorMaterial);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // Add background image as floor texture if available
    if (backgroundImage?.url) {
      const textureLoader = new THREE.TextureLoader();
      textureLoader.load(backgroundImage.url, (texture) => {
        floorMaterial.map = texture;
        floorMaterial.needsUpdate = true;
      });
    }

    updateScene();
  };

  const updateScene = () => {
    if (!sceneRef.current) return;

    const scene = sceneRef.current;

    // Remove existing booth meshes
    const boothsToRemove = scene.children.filter(child => 
      child.userData.type === 'booth' || child.userData.type === 'element'
    );
    boothsToRemove.forEach(booth => scene.remove(booth));

    // Add 3D elements
    elements.forEach((element) => {
      const mesh = createElement3D(element);
      if (mesh) {
        scene.add(mesh);
      }
    });
  };

  const createElement3D = (element: AnyCanvasElement): THREE.Object3D | null => {
    const { x, y, width, height, type } = element;

    // Convert 2D coordinates to 3D (scale down for better viewing)
    const scale = 0.1;
    const posX = (x - 600) * scale; // Center around origin
    const posZ = (y - 400) * scale;

    switch (type) {
      case 'booth': {
        const booth = element as BoothElement;
        
        // Create booth geometry
        const geometry = new THREE.BoxGeometry(
          width * scale,
          5, // Height in 3D
          height * scale
        );

        // Booth color based on status
        let color = 0x90EE90; // Light green for available
        if (booth.status === 'reserved') color = 0xFFD700; // Gold
        if (booth.status === 'sold') color = 0xFF6B6B; // Light red
        if (booth.status === 'on-hold') color = 0x87CEEB; // Sky blue

        // Highlight selected booth
        if (selectedBoothId === booth.id) {
          color = 0x4169E1; // Royal blue for selected
        }

        const material = new THREE.MeshLambertMaterial({ 
          color,
          transparent: true,
          opacity: 0.8
        });

        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(posX, 2.5, posZ);
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        // Add booth number as text (simplified)
        const textGeometry = new THREE.PlaneGeometry(width * scale * 0.8, 2);
        const textMaterial = new THREE.MeshBasicMaterial({ 
          color: 0x000000,
          transparent: true,
          opacity: 0.8
        });
        const textMesh = new THREE.Mesh(textGeometry, textMaterial);
        textMesh.position.set(posX, 6, posZ);
        textMesh.lookAt(cameraRef.current?.position || new THREE.Vector3(0, 50, 50));

        // Group booth and text
        const group = new THREE.Group();
        group.add(mesh);
        group.add(textMesh);
        group.userData = { 
          type: 'booth', 
          id: booth.id,
          element: booth
        };

        // Add click handler
        mesh.userData = group.userData;

        return group;
      }

      case 'wall':
      case 'shape': {
        const geometry = new THREE.BoxGeometry(
          width * scale,
          8, // Taller for walls
          Math.max(height * scale, 1)
        );

        const material = new THREE.MeshLambertMaterial({ 
          color: 0x8B4513, // Brown for walls
          transparent: true,
          opacity: 0.9
        });

        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(posX, 4, posZ);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData = { 
          type: 'element', 
          id: element.id,
          element
        };

        return mesh;
      }

      case 'furniture': {
        const geometry = new THREE.BoxGeometry(
          width * scale,
          3, // Lower height for furniture
          height * scale
        );

        const material = new THREE.MeshLambertMaterial({ 
          color: 0x8A2BE2, // Blue violet for furniture
          transparent: true,
          opacity: 0.7
        });

        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(posX, 1.5, posZ);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData = { 
          type: 'element', 
          id: element.id,
          element
        };

        return mesh;
      }

      default:
        return null;
    }
  };

  const animate = () => {
    frameRef.current = requestAnimationFrame(animate);

    if (controlsRef.current) {
      controlsRef.current.update();
    }

    if (rendererRef.current && sceneRef.current && cameraRef.current) {
      rendererRef.current.render(sceneRef.current, cameraRef.current);
    }
  };

  const cleanup = () => {
    if (frameRef.current) {
      cancelAnimationFrame(frameRef.current);
    }

    if (rendererRef.current && mountRef.current) {
      mountRef.current.removeChild(rendererRef.current.domElement);
      rendererRef.current.dispose();
    }
  };

  // Handle click events
  useEffect(() => {
    if (!rendererRef.current || !onBoothClick) return;

    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();

    const handleClick = (event: MouseEvent) => {
      if (!sceneRef.current || !cameraRef.current || !rendererRef.current) return;

      const rect = rendererRef.current.domElement.getBoundingClientRect();
      mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(mouse, cameraRef.current);
      const intersects = raycaster.intersectObjects(sceneRef.current.children, true);

      if (intersects.length > 0) {
        const object = intersects[0].object;
        if (object.userData.type === 'booth' && object.userData.id) {
          onBoothClick(object.userData.id);
        }
      }
    };

    const canvas = rendererRef.current.domElement;
    canvas.addEventListener('click', handleClick);

    return () => {
      canvas.removeEventListener('click', handleClick);
    };
  }, [onBoothClick]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full bg-gray-100">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p className="text-gray-600">Loading 3D View...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full">
      <div ref={mountRef} className="w-full h-full" />
      
      {/* 3D Controls Info */}
      <div className="absolute bottom-4 left-4 bg-black bg-opacity-75 text-white text-xs p-3 rounded-lg">
        <div className="space-y-1">
          <div>🖱️ Click & drag to rotate</div>
          <div>🎯 Scroll to zoom</div>
          <div>📦 Click booths for details</div>
        </div>
      </div>

      {/* View Info */}
      <div className="absolute top-4 left-4 bg-white bg-opacity-90 text-gray-800 text-sm p-3 rounded-lg shadow-lg">
        <div className="flex items-center space-x-2">
          <div className="w-3 h-3 bg-green-400 rounded"></div>
          <span>Available</span>
        </div>
        <div className="flex items-center space-x-2">
          <div className="w-3 h-3 bg-yellow-400 rounded"></div>
          <span>Reserved</span>
        </div>
        <div className="flex items-center space-x-2">
          <div className="w-3 h-3 bg-red-400 rounded"></div>
          <span>Sold</span>
        </div>
        <div className="flex items-center space-x-2">
          <div className="w-3 h-3 bg-blue-600 rounded"></div>
          <span>Selected</span>
        </div>
      </div>
    </div>
  );
};