import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

type Props = {
  blob: Blob
}

export function ModelViewer({ blob }: Props) {
  const hostRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!hostRef.current) return
    const host = hostRef.current
    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#eef1ec')

    const camera = new THREE.PerspectiveCamera(45, host.clientWidth / host.clientHeight, 0.01, 1000)
    camera.position.set(3, 2, 4)

    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(host.clientWidth, host.clientHeight)
    host.appendChild(renderer.domElement)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true

    scene.add(new THREE.HemisphereLight(0xffffff, 0x6b7280, 2))
    const light = new THREE.DirectionalLight(0xffffff, 3)
    light.position.set(5, 5, 5)
    scene.add(light)

    let object: THREE.Object3D | null = null
    const url = URL.createObjectURL(blob)
    const loader = new GLTFLoader()
    loader.load(url, (gltf) => {
      object = gltf.scene
      const box = new THREE.Box3().setFromObject(object)
      const size = box.getSize(new THREE.Vector3())
      const maxSize = Math.max(size.x, size.y, size.z, 0.001)
      object.scale.setScalar(2 / maxSize)
      box.setFromObject(object)
      box.getCenter(controls.target)
      scene.add(object)
    })

    let frame = 0
    const animate = () => {
      frame = requestAnimationFrame(animate)
      controls.update()
      renderer.render(scene, camera)
    }
    animate()

    const resize = () => {
      camera.aspect = host.clientWidth / host.clientHeight
      camera.updateProjectionMatrix()
      renderer.setSize(host.clientWidth, host.clientHeight)
    }
    window.addEventListener('resize', resize)

    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', resize)
      controls.dispose()
      renderer.dispose()
      URL.revokeObjectURL(url)
      host.removeChild(renderer.domElement)
      if (object) scene.remove(object)
    }
  }, [blob])

  return <div ref={hostRef} className="h-full min-h-[260px] w-full" />
}
