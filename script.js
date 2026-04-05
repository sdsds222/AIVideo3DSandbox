import * as THREE from './js/three.module.js'
import { OrbitControls } from './js/OrbitControls.js'
import { GLTFLoader } from './js/GLTFLoader.js';
import { RGBELoader } from './js/RGBELoader.js';
import { TransformControls } from './js/TransformControls.js';
import { CharacterControls } from './CharacterControls.js';
import * as CANNON from './js/cannon-es.js'
import { FBXLoader } from "./js/FBXLoader.js"
import { MarchingCubes } from './js/MarchingCubes.js';

// --- 全局画幅锁定 (16:9) ---
const TARGET_ASPECT = 16 / 9;
var WIDTH, HEIGHT;
var renderer, scene, camera, orbitcontrols, world, transformControls;
var clock = new THREE.Clock();
var characterControls;
var CharacterBody;
var transitionEditorWindow, closeTransitionEditor, leftObjectsList, rightObjectsList, transitionList, transitionEditContent;
let currentTransitionIndices = { left: -1, right: -1 };

// --- Scene Management ---
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();
let managedObjects = [];
let selectedObject = null;
let clipboard = null;
let objectIdCounter = 1;

// --- Keyframing variables ---
let keyframes = [];
let activeKeyframeId = null;
let allAnimations = [];
let stagedDeletes = new Set();
let lastGeneratedPrompt = null;
let lastGeneratedJSON = null;

// --- 按键状态 ---
const keysPressed = {}
var jumpNumber = 0;
const jumpSpeed = 0.03;

// 摄像机恢复缓冲
let _pendingCameraRestore = null;

// ======================================================
// 🎬 视频提示词生成模板 (V14.0 终极灵活与防加戏约束版)
// ======================================================
const VIDEO_PROMPT_TEMPLATE = `# Role
你是一位具备顶级空间解析能力的 AI 视频摄影指导。
你的任务是：全面统筹并交叉分析 JSON 中提供的【所有】维度数据（绝对坐标、相对角度、构图比例、状态文本等），在脑海中完整重建三维物理沙盘后，再输出毫无歧义、高度具象的中文画面描述。同时生成强力防加戏约束。

# 🚨 防抖与微小误差过滤 (Deadzone)
如果坐标位移极小，或 relativeRotation (相对角度) 变化在 5 度以内，直接判定为【机位锁定 / 静态注视】，切勿将人工手抖过度解读为“缓慢推移”或“轻微晃动”。只提取宏观的、意图明显的运动轨迹。

# Core Directive 1: 全维数据综合推理 (Holistic Synthesis) - 【核心必读】
你必须将以下所有信息作为一个整体来交叉比对，绝对不能孤立地只看单一参数：
必须执行的数学推演 (解决左右不分的核心)
面对明显的摄像机位移，绝对禁止看世界坐标 X/Y/Z 的增减！你必须严格按以下数学逻辑推导真实方向：
1. 构建局部坐标系：
   - 前向量 (Forward) = cameraDirection
   - 右向量 (Right) = cameraDirection 叉乘 世界向上向量 [0, 1, 0]
2. 计算位移向量 (V)：V = 当前帧 camera3DPosition 减去 上一帧 camera3DPosition。
3. 真实方向判定 (核心点积运算)：
   - 【左右移动】：计算 V 与【右向量】的点积。若结果 > 0，则摄像机在向其【右侧】移动；若 < 0，则向其【左侧】移动。
   - 【前后移动】：计算 V 与【前向量】的点积。若结果 > 0，则摄像机在向【前】推进；若 < 0，则向【后】拉远。
   - 【上下移动】：直接看 Y 轴变化，增大为升，减小为降。
4. 姿态基准：结合物体的 worldRotation (绝对三轴) 判断它在世界中的摆放姿态（如：直立、平躺、倾斜）。这是判定一切视觉效果的物理基础。
5. 运镜轨迹与节奏：结合 camera3DPosition 的宏观跨度、cameraDirection 的空间朝向，以及 cameraTransition 的文本（如缓慢、快速），推演摄影机在空间中的物理运动路线与速度感。
6. 相对视角破译：将上述轨迹与对象的 relativeRotation [Pitch, Yaw, Roll] 深度结合。Yaw 决定你在物体的哪一面（0度正前，±90度左右，180度后方），Pitch 决定你的机位高低（正数俯瞰，负数仰视，0度平视）。
7. 构图景别：综合 screenData 的尺寸占比变化，印证是推镜头（特写放大）还是拉镜头（全景退后）。
要求：在生成描述前，必须综合以上要求，推理出毫无破绽的全局运动逻辑。说明镜头摄像机移动或者旋转角度的时候，必须要从镜头的相对位置和角度出发，说明相对上一帧的镜头的移动方向。镜头动作的时候，不要只是说移动到物体的方位，必须加上有关镜头移动的叙述，防止误判方向。

# Core Directive 2: 消除方向歧义与具象化表达
- 严禁依靠世界坐标 X/Y/Z 的增减来直觉判断左右！必须严格以 relativeRotation 的变化为准。
- 环绕判定：如果相对 Yaw 发生平滑且连贯的大幅度变化，同时伴随位置偏移，这绝对是围绕物体的【环绕】运镜。
- 空间锚定：描述运镜必须锚定场景参照物。必须明确是“摄像机向左平移”，还是“镜头移动到物体的左侧”。
- 在生成描述时，必须严格区分“瞬时姿态”与“连续演变”。【】符号必须且只能用于包裹对象的名称 (name)，绝对禁止将任何描述语包入括号。静态描述 (staticState) 仅代表该关键帧时刻对象的瞬时物理属性，必须作为画面起幅或定格的视觉基准；而动作过渡 (actionTransition) 则描述从上一帧到本帧运动过程中持续发生的行为。
示范：严禁写成“【平躺在桌面的手机1】”，必须写为“平躺在桌面的**【手机1】”。若 actionTransition 为“屏幕逐渐亮起”，应描述为：“随着平躺在桌面的【手机1】**屏幕逐渐亮起，机位开始向左平滑摇摄”。

# 🚨 强制输出视频模型约束 (下游防加戏指令)
在生成的运镜提示词末尾，你必须原封不动地附加以下约束指令，作为给视频生成大模型的严重警告：
“【要求视频生成模型】：保持画面高度纯净与时空一致性，严禁出现物体形变或闪烁。绝对忠于上述文本描述，严禁擅自添加任何未提及的元素、人物、动物、天气或光影特效，保持纯粹客观的物理摄影机视角，拒绝任何多余的戏剧化脑补。”

# Output Guidelines
- 彻底放开词汇限制：基于你全面综合推理出的运镜轨迹，自由调用最贴切的中文影视视听语言（如：平滑跟拍、动态抬升、大半径环绕俯视等）。
- 输出格式：纯中文，高信息密度的连贯短句。提到对象时务必使用【】标注。严禁输出任何推导分析过程或具体的坐标/角度数字。

# Input Data:
{scenes}

# 最终中文 Prompt:`;

// ======================================================
// 📐 空间几何与 2D 投影计算工具
// ======================================================

function getScreenData(mesh, camera) {
    mesh.updateMatrixWorld();
    const box = new THREE.Box3().setFromObject(mesh);
    if (box.isEmpty()) return { x: 50, y: 50, width: 10, height: 10 };

    const vertices = [
        new THREE.Vector3(box.min.x, box.min.y, box.min.z),
        new THREE.Vector3(box.min.x, box.min.y, box.max.z),
        new THREE.Vector3(box.min.x, box.max.y, box.min.z),
        new THREE.Vector3(box.min.x, box.max.y, box.max.z),
        new THREE.Vector3(box.max.x, box.min.y, box.min.z),
        new THREE.Vector3(box.max.x, box.min.y, box.max.z),
        new THREE.Vector3(box.max.x, box.max.y, box.min.z),
        new THREE.Vector3(box.max.x, box.max.y, box.max.z)
    ];

    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let pointsInFront = 0;

    vertices.forEach(v => {
        v.project(camera);
        if (v.z < 1) pointsInFront++;
        const sx = (v.x * 0.5 + 0.5) * 100;
        const sy = (-(v.y) * 0.5 + 0.5) * 100;
        if (sx < minX) minX = sx;
        if (sx > maxX) maxX = sx;
        if (sy < minY) minY = sy;
        if (sy > maxY) maxY = sy;
    });

    if (pointsInFront === 0) return { x: -100, y: -100, width: 0, height: 0 };

    minX = Math.max(0, Math.min(100, minX));
    maxX = Math.max(0, Math.min(100, maxX));
    minY = Math.max(0, Math.min(100, minY));
    maxY = Math.max(0, Math.min(100, maxY));

    const width = Math.round(maxX - minX);
    const height = Math.round(maxY - minY);
    const x = Math.round((minX + maxX) / 2);
    const y = Math.round((minY + maxY) / 2);

    return { x, y, width, height };
}

function getCameraPitch(camera) {
    const camDir = new THREE.Vector3();
    camera.getWorldDirection(camDir);
    return Math.round(Math.asin(camDir.y) * THREE.MathUtils.RAD2DEG);
}

// 核心升级：计算物体的绝对三轴姿态与摄像机相对三轴观察角
function getAdvancedAngles(mesh, camera) {
    // 1. 绝对三轴偏转 (World Euler)
    const worldEuler = new THREE.Euler().setFromQuaternion(mesh.quaternion, 'YXZ');
    const absX = Math.round(THREE.MathUtils.radToDeg(worldEuler.x));
    let absY = Math.round(THREE.MathUtils.radToDeg(worldEuler.y)) % 360;
    if (absY < 0) absY += 360;
    const absZ = Math.round(THREE.MathUtils.radToDeg(worldEuler.z));

    // 2. 相对三轴偏转 (Relative Camera Angles)
    const invMat = new THREE.Matrix4().copy(mesh.matrixWorld).invert();
    const camLocalPos = camera.position.clone().applyMatrix4(invMat);

    // 相对偏航角 (Relative Yaw): 0=正前, 90=右侧, -90=左侧, 180=正后
    const relYaw = Math.round(Math.atan2(camLocalPos.x, camLocalPos.z) * THREE.MathUtils.RAD2DEG);
    
    // 相对俯仰角 (Relative Pitch): 0=平视, 正数=俯视(相机在上方), 负数=仰视
    const horizontalDist = Math.sqrt(camLocalPos.x * camLocalPos.x + camLocalPos.z * camLocalPos.z);
    const relPitch = Math.round(Math.atan2(camLocalPos.y, horizontalDist) * THREE.MathUtils.RAD2DEG);

    // 相对翻滚角 (Relative Roll): 相机自身的倾斜角度
    const camEuler = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
    const relRoll = Math.round(THREE.MathUtils.radToDeg(camEuler.z));

    return {
        worldRotation: [absX, absY, absZ],
        relativeRotation: [relPitch, relYaw, relRoll]
    };
}

// ======================================================
// 方块 Group 结构相关函数
// ======================================================

function createBoxGroup(textureSrc) {
    const group = new THREE.Group();
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const boxMat = new THREE.MeshStandardMaterial({
        color: 0x88aacc, roughness: 0.6, transparent: true, opacity: 0.22, side: THREE.FrontSide, depthWrite: false
    });
    const boxMesh = new THREE.Mesh(boxGeo, boxMat);
    boxMesh.name = 'box_shell';
    group.add(boxMesh);

    const planeGeo = new THREE.PlaneGeometry(1, 1);
    const planeMat = new THREE.MeshStandardMaterial({
        color: 0xffffff, roughness: 0.5, transparent: true, opacity: 1.0, side: THREE.DoubleSide, depthWrite: false
    });
    const planeMesh = new THREE.Mesh(planeGeo, planeMat);
    planeMesh.name = 'texture_plane';
    planeMesh.position.z = 0.499;
    group.add(planeMesh);

    if (textureSrc) _loadTextureOntoPlane(planeMesh, textureSrc);
    return group;
}

function _loadTextureOntoPlane(planeMesh, textureSrc) {
    new THREE.TextureLoader().load(textureSrc, (texture) => {
        texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
        planeMesh.material.map = texture;
        planeMesh.material.color.set(0xffffff);
        planeMesh.material.needsUpdate = true;
    });
}

function _getTexturePlane(group) {
    return group.getObjectByName('texture_plane');
}

function getFrontTextureSrc(group) {
    const plane = _getTexturePlane(group);
    if (plane && plane.material.map && plane.material.map.image) return plane.material.map.image.src;
    return null;
}

function applyTextureToFront(group, textureSrc) {
    const plane = _getTexturePlane(group);
    if (plane) _loadTextureOntoPlane(plane, textureSrc);
}

function clearFrontTexture(group) {
    const plane = _getTexturePlane(group);
    if (plane) {
        if (plane.material.map) { plane.material.map.dispose(); }
        plane.material.map = null;
        plane.material.needsUpdate = true;
    }
}

function disposeBoxGroup(group) {
    group.traverse((child) => {
        if (child.isMesh) {
            child.geometry.dispose();
            if (Array.isArray(child.material)) {
                child.material.forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
            } else {
                if (child.material.map) child.material.map.dispose();
                child.material.dispose();
            }
        }
    });
}

// ======================================================
// 初始化与动画循环
// ======================================================

window.addEventListener('DOMContentLoaded', () => {
    document.body.style.backgroundColor = '#000';
    document.body.style.margin = '0';
    document.body.style.overflow = 'hidden';
    init();
    animate();
});

function animate() {
    if (jumpNumber == 1) { CharacterBody.position.y += jumpSpeed; }
    else if (jumpNumber == 2) { CharacterBody.position.y -= jumpSpeed; }

    let deltaTime = clock.getDelta();

    if (characterControls) characterControls.update(deltaTime, keysPressed);
    if (orbitcontrols.enabled) orbitcontrols.update();

    if (_pendingCameraRestore) {
        const { position, quaternion, target } = _pendingCameraRestore;
        _pendingCameraRestore = null;
        orbitcontrols.target.copy(target);
        camera.position.copy(position);
        camera.quaternion.copy(quaternion);
        const wasDamping = orbitcontrols.enableDamping;
        orbitcontrols.enableDamping = false;
        orbitcontrols.update();
        orbitcontrols.enableDamping = wasDamping;
    }

    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    document.getElementById('camera-stats').innerHTML = `
    POS: [${camera.position.x.toFixed(1)}, ${camera.position.y.toFixed(1)}, ${camera.position.z.toFixed(1)}]<br>
    DIR: [${dir.x.toFixed(2)}, ${dir.y.toFixed(2)}, ${dir.z.toFixed(2)}]
    `;
    requestAnimationFrame(animate);
    renderer.render(scene, camera);
}

document.addEventListener('keydown', (event) => {
    if (event.ctrlKey && characterControls) characterControls.switchRunToggle();
    if (event.code == "Space") jumpNumber = 1;
    else if (event.shiftKey) jumpNumber = 2;
    else keysPressed[event.key.toLowerCase()] = true;
}, false);

document.addEventListener('keyup', (event) => {
    keysPressed[event.key.toLowerCase()] = false;
    jumpNumber = 0;
}, false);

window.addEventListener('pointerdown', onPointerDown, false);

function onPointerDown(event) {
    if (event.target.closest('#timeline-controls') || event.target.closest('#edit-panel')) return;
    if (event.button !== 0) return;

    const rect = renderer.domElement.getBoundingClientRect();
    mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    mouse.y = - ((event.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);
    const visibleObjects = managedObjects.filter(o => o.mesh.visible).map(o => o.mesh);
    const intersects = raycaster.intersectObjects(visibleObjects, true);

    if (intersects.length > 0) {
        const object = intersects[0].object;
        let parent = object;
        while (parent.parent && !managedObjects.some(o => o.mesh === parent)) {
            parent = parent.parent;
        }
        const wrapper = managedObjects.find(o => o.mesh === parent);
        if (wrapper) {
            if (wrapper.id === 'character') { selectObject(null); return; }
            selectObject(wrapper);
        }
    } else {
        if (!transformControls.dragging) selectObject(null);
    }
}

function init() {
    initRenderer();
    initScene();
    initLights();
    initCamera();
    initControls();
    initTransformControls();
    initTimelineUI();
    initSettings();
    generateFloor();
    initGlb();
    resizeWindow();
}

function initRenderer() {
    var container = document.getElementById('container');
    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(renderer.domElement);
}

function initScene() {
    scene = new THREE.Scene();
    const cubeTextureLoader = new THREE.CubeTextureLoader();
    cubeTextureLoader.setPath('./imgs/');
    scene.background = cubeTextureLoader.load(['2.png', '3.png', '4.png', '5.png', '0.png', '1.png']);
    new RGBELoader().setPath('./imgs/').load('kloppenheim_12.hdr', function (texture) {
        texture.mapping = THREE.EquirectangularReflectionMapping;
        scene.environment = texture;
    });
    world = new CANNON.World();
    world.gravity.set(0, -9.8, 0);
}

function initCamera() {
    camera = new THREE.PerspectiveCamera(45, TARGET_ASPECT, 0.1, 1000);
    camera.position.set(0, 10, -6);
}

function initControls() {
    orbitcontrols = new OrbitControls(camera, renderer.domElement);
    orbitcontrols.enableDamping = true;
    orbitcontrols.dampingFactor = 0.25;
    orbitcontrols.rotateSpeed = 0.5;
    orbitcontrols.target = new THREE.Vector3(0, 1, 0);
}

function initTransformControls() {
    transformControls = new TransformControls(camera, renderer.domElement);
    transformControls.addEventListener('dragging-changed', function (event) {
        orbitcontrols.enabled = !event.value;
    });
    transformControls.addEventListener('objectChange', () => {
        if (selectedObject && selectedObject.id === 'character') {
            CharacterBody.position.copy(selectedObject.mesh.position);
        }
    });
    scene.add(transformControls);
}

function initLights() {
    scene.add(new THREE.AmbientLight(0xffffff, 0.5));
    const dirLight = new THREE.DirectionalLight(0xffffff, 1);
    dirLight.position.set(-60, 100, 50);
    scene.add(dirLight);
}

function generateFloor() {
    const textureLoader = new THREE.TextureLoader();
    const grassTexture = textureLoader.load("./imgs/grass.jpg");
    const geometry = new THREE.PlaneGeometry(320, 320, 300, 300);
    const material = new THREE.MeshPhongMaterial({ map: grassTexture, emissive: 0x000000 });
    grassTexture.wrapS = grassTexture.wrapT = THREE.RepeatWrapping;
    grassTexture.repeat.set(30, 30);
    const floor = new THREE.Mesh(geometry, material);
    floor.name = 'ground_floor';
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    scene.add(floor);
}

function initGlb() {
    const dummyModelForMixer = new THREE.Object3D();
    const mixer = new THREE.AnimationMixer(dummyModelForMixer);
    const animationsMap = new Map();
    allAnimations = ['Idle', 'Walk', 'Run'];
    allAnimations.forEach(name => {
        const clip = new THREE.AnimationClip(name, -1, []);
        animationsMap.set(name, mixer.clipAction(clip));
    });

    characterControls = new CharacterControls(null, mixer, animationsMap, orbitcontrols, camera, 'Idle', null);
    const characterMeshPlaceholder = new THREE.Object3D();
    characterMeshPlaceholder.name = 'character_placeholder';

    const characterObject = {
        id: 'character', type: 'character', mesh: characterMeshPlaceholder, controls: characterControls
    };
    managedObjects.push(characterObject);

    const characterBody = new CANNON.Body({
        shape: new CANNON.Cylinder(0.4, 0.4, 1.8),
        position: new CANNON.Vec3(0, 0.9, 0),
        mass: 10,
        material: new CANNON.Material({ friction: 0.1, restitution: 0 }),
    });
    world.addBody(characterBody);
    CharacterBody = characterBody;
    characterControls.model = characterBody;

    addKeyframe();
}

function resizeWindow() {
    let w = window.innerWidth, h = window.innerHeight;
    let targetW = w, targetH = h;
    if (w / h > TARGET_ASPECT) { targetW = h * TARGET_ASPECT; } 
    else { targetH = w / TARGET_ASPECT; }

    renderer.setSize(targetW, targetH);
    renderer.domElement.style.width = targetW + 'px';
    renderer.domElement.style.height = targetH + 'px';
    renderer.domElement.style.position = 'absolute';
    renderer.domElement.style.left = (w - targetW) / 2 + 'px';
    renderer.domElement.style.top = (h - targetH) / 2 + 'px';

    camera.aspect = TARGET_ASPECT;
    camera.updateProjectionMatrix();
}

window.addEventListener('resize', resizeWindow, false);
window.addEventListener("orientationchange", resizeWindow);

// ======================================================
// TIMELINE AND PROMPT GENERATION UI
// ======================================================

function initTimelineUI() {
    const statsDiv = document.createElement('div');
    statsDiv.id = 'camera-stats';
    statsDiv.style.cssText = 'position:absolute; top:10px; left:10px; color:#0f0; background:rgba(0,0,0,0.5); padding:8px; font-family:monospace; pointer-events:none; z-index:1000; font-size:12px;';
    document.body.appendChild(statsDiv);

    const container = document.createElement('div');
    container.id = 'timeline-controls';
    container.style.cssText = 'position:absolute; bottom:0; left:0; width:100%; background:rgba(0,0,0,0.7); color:white; display:flex; flex-direction:column; z-index:10;';
    document.body.appendChild(container);

    const topBar = document.createElement('div');
    topBar.style.cssText = 'padding:5px; display:flex; gap:10px; align-items:center; border-bottom:1px solid #555;';
    container.appendChild(topBar);

    const addFrameBtn = document.createElement('button');
    addFrameBtn.textContent = '添加新关键帧';
    addFrameBtn.onclick = (e) => { addKeyframe(); e.target.blur(); };
    topBar.appendChild(addFrameBtn);

    const updateFrameBtn = document.createElement('button');
    updateFrameBtn.textContent = '保存并计算当前帧';
    updateFrameBtn.onclick = (e) => { updateKeyframeFromScene(); e.target.blur(); };
    topBar.appendChild(updateFrameBtn);

    const addObjectBtn = document.createElement('button');
    addObjectBtn.textContent = '添加物体';
    addObjectBtn.onclick = (e) => { addObject(); e.target.blur(); };
    topBar.appendChild(addObjectBtn);

    const deleteObjectBtn = document.createElement('button');
    deleteObjectBtn.id = 'delete-object-btn';
    deleteObjectBtn.textContent = '删除物体';
    deleteObjectBtn.style.display = 'none';
    deleteObjectBtn.onclick = (e) => { deleteSelectedObject(); e.target.blur(); };
    topBar.appendChild(deleteObjectBtn);

    const copyObjectBtn = document.createElement('button');
    copyObjectBtn.id = 'copy-object-btn';
    copyObjectBtn.textContent = '复制';
    copyObjectBtn.style.display = 'none';
    copyObjectBtn.onclick = (e) => { copySelectedObject(); e.target.blur(); };
    topBar.appendChild(copyObjectBtn);

    const pasteObjectBtn = document.createElement('button');
    pasteObjectBtn.id = 'paste-object-btn';
    pasteObjectBtn.textContent = '粘贴';
    pasteObjectBtn.style.display = 'none';
    pasteObjectBtn.onclick = (e) => { pasteObject(); e.target.blur(); };
    topBar.appendChild(pasteObjectBtn);

    const separator = document.createElement('span');
    separator.id = 'transform-controls-separator';
    separator.style.cssText = 'border-left: 2px solid #555; margin: 0 5px; display: none;';
    topBar.appendChild(separator);

    const moveBtn = document.createElement('button');
    moveBtn.textContent = '移动 (W)'; moveBtn.className = 'transform-mode-btn'; moveBtn.style.display = 'none';
    moveBtn.onclick = (e) => { transformControls.setMode('translate'); e.target.blur(); };
    topBar.appendChild(moveBtn);

    const rotateBtn = document.createElement('button');
    rotateBtn.textContent = '旋转 (E)'; rotateBtn.className = 'transform-mode-btn'; rotateBtn.style.display = 'none';
    rotateBtn.onclick = (e) => { transformControls.setMode('rotate'); e.target.blur(); };
    topBar.appendChild(rotateBtn);

    const scaleBtn = document.createElement('button');
    scaleBtn.textContent = '缩放 (R)'; scaleBtn.className = 'transform-mode-btn'; scaleBtn.style.display = 'none';
    scaleBtn.onclick = (e) => { transformControls.setMode('scale'); e.target.blur(); };
    topBar.appendChild(scaleBtn);

    const barOuter = document.createElement('div');
    barOuter.style.cssText = 'position:relative; border-top:1px solid #444;';
    container.appendChild(barOuter);

    const buttonContainer = document.createElement('div');
    buttonContainer.style.cssText = 'position:absolute; top:6px; right:8px; z-index:2; display:flex; gap:8px;';
    barOuter.appendChild(buttonContainer);

    const generatePromptBtn = document.createElement('button');
    generatePromptBtn.textContent = '生成视频提示词';
    generatePromptBtn.style.cssText = 'padding:4px 10px; font-size:12px; background:#2a5298; color:white; border:none; border-radius:4px; cursor:pointer;';
    generatePromptBtn.onclick = (e) => { generatePrompt(); e.target.blur(); };
    buttonContainer.appendChild(generatePromptBtn);

    const viewOutputBtn = document.createElement('button');
    viewOutputBtn.textContent = '查看输出';
    viewOutputBtn.style.cssText = 'padding:4px 10px; font-size:12px; background:#4A5568; color:white; border:none; border-radius:4px; cursor:pointer;';
    viewOutputBtn.onclick = (e) => {
        if (lastGeneratedPrompt && lastGeneratedJSON) showPromptOutput(lastGeneratedPrompt, lastGeneratedJSON);
        else alert('请先生成提示词。');
        e.target.blur();
    };
    buttonContainer.appendChild(viewOutputBtn);

    const keyframesBar = document.createElement('div');
    keyframesBar.id = 'keyframes-bar-wrapper';
    keyframesBar.style.cssText = 'display:flex; align-items:stretch; min-height:90px; padding-top:28px;';
    barOuter.appendChild(keyframesBar);

    const kfScroll = document.createElement('div');
    kfScroll.id = 'keyframes-bar';
    kfScroll.style.cssText = 'display:flex; padding:10px; gap:10px; overflow-x:auto; flex:1; align-items:center;';
    keyframesBar.appendChild(kfScroll);

    const divider = document.createElement('div');
    divider.style.cssText = 'width:1px; background:#555; margin:8px 0;';
    keyframesBar.appendChild(divider);

    const camSection = document.createElement('div');
    camSection.id = 'camera-panel';
    camSection.style.cssText = 'width:260px; flex-shrink:0; padding:10px 14px; display:flex; flex-direction:column; justify-content:center; gap:4px;';
    camSection.innerHTML = '<div style="font-size:12px;color:#7ec8e3;font-weight:bold;margin-bottom:2px;">摄像机过渡</div><div id="camera-panel-content" style="font-size:12px;color:#aaa;">请先选中一个关键帧。</div>';
    keyframesBar.appendChild(camSection);

    const divider2 = document.createElement('div');
    divider2.style.cssText = 'width:1px; background:#555; margin:8px 0;';
    keyframesBar.appendChild(divider2);

    const envSection = document.createElement('div');
    envSection.id = 'env-panel';
    envSection.style.cssText = 'width:260px; flex-shrink:0; padding:10px 14px; display:flex; flex-direction:column; justify-content:center; gap:4px;';
    envSection.innerHTML = '<div style="font-size:12px;color:#a8e6a3;font-weight:bold;margin-bottom:2px;">当前场景环境描述</div><div id="env-panel-content" style="font-size:12px;color:#aaa;">请先选中一个关键帧。</div>';
    keyframesBar.appendChild(envSection);

    const editPanel = document.createElement('div');
    editPanel.id = 'edit-panel';
    editPanel.style.cssText = 'position:absolute; right:10px; top:10px; background:rgba(40,40,40,0.8); color:white; padding:15px; border-radius:8px; z-index:11; display:none; width:300px;';
    document.body.appendChild(editPanel);
    editPanel.innerHTML = '<h3 id="edit-panel-title">编辑面板</h3><div id="edit-panel-content">请先选中一个关键帧和一个物体</div>';

    const promptModal = document.createElement('div');
    promptModal.id = 'prompt-output-modal';
    promptModal.style.cssText = 'display:none; position:fixed; z-index:100; left:0; top:0; width:100%; height:100%; overflow:auto; background-color:rgba(0,0,0,0.6); color:#333; font-family:sans-serif;';
    promptModal.innerHTML = `
        <div style="background-color: #fefefe; margin: 10% auto; padding: 20px; border: 1px solid #888; width: 80%; max-width: 800px; border-radius: 8px; position: relative;">
            <span id="close-prompt-modal" style="color: #aaa; float: right; font-size: 28px; font-weight: bold; cursor: pointer;">&times;</span>
            <h2 style="margin-top: 0;">生成结果</h2>
            <h3 style="margin-bottom: 5px;">最终英文 Prompt</h3>
            <textarea id="final-prompt-output" readonly style="width: 100%; height: 150px; box-sizing: border-box; padding: 5px; border: 1px solid #ccc; border-radius: 4px; background: #f0f0f0; resize: vertical;"></textarea>
            <button id="copy-final-prompt" style="padding: 8px 12px; margin-top: 5px; cursor: pointer;">复制 Prompt</button>
            <h3 style="margin-top: 20px; margin-bottom: 5px;">原始 JSON 数据</h3>
            <textarea id="raw-json-output" readonly style="width: 100%; height: 200px; box-sizing: border-box; padding: 5px; border: 1px solid #ccc; border-radius: 4px; background: #f0f0f0; resize: vertical;"></textarea>
            <button id="copy-raw-json" style="padding: 8px 12px; margin-top: 5px; cursor: pointer;">复制 JSON</button>
        </div>`;
    document.body.appendChild(promptModal);

    document.getElementById('close-prompt-modal').onclick = () => promptModal.style.display = 'none';
    window.addEventListener('click', (e) => { if (e.target == promptModal) promptModal.style.display = "none"; });

    document.getElementById('copy-final-prompt').onclick = (e) => {
        navigator.clipboard.writeText(document.getElementById('final-prompt-output').value).then(() => {
            e.target.textContent = '已复制!'; setTimeout(() => { e.target.textContent = '复制 Prompt'; }, 2000);
        });
    };
    document.getElementById('copy-raw-json').onclick = (e) => {
        navigator.clipboard.writeText(document.getElementById('raw-json-output').value).then(() => {
            e.target.textContent = '已复制!'; setTimeout(() => { e.target.textContent = '复制 JSON'; }, 2000);
        });
    };
}

function addObject() {
    const group = createBoxGroup(null);
    const placement = getPlacementPosition();
    group.position.copy(placement.position);
    if (placement.intersectedObject && placement.intersectedObject.name === 'ground_floor') { group.position.y += 0.5; }

    const dir = new THREE.Vector3().subVectors(camera.position, group.position).setY(0).normalize();
    if (dir.lengthSq() > 0.0001) group.rotation.y = Math.atan2(dir.x, dir.z);

    scene.add(group);
    const newName = '物体' + objectIdCounter++;
    group.name = newName;

    const newObject = { id: 'obj_' + Date.now(), name: newName, type: 'primitive', mesh: group };
    managedObjects.push(newObject);
    selectObject(newObject);
}

function deleteSelectedObject() {
    if (!selectedObject || selectedObject.id === 'character') { alert('请先选择一个非角色的物体。'); return; }
    if (!activeKeyframeId) { alert('请先选择一个关键帧。'); return; }

    stagedDeletes.add(selectedObject.id);
    selectedObject.mesh.visible = false;
    setTimeout(() => { selectObject(null); updateEditPanel(); }, 0);
}

function copySelectedObject() {
    if (!selectedObject) { alert('请先选择一个物体。'); return; }
    if (selectedObject.id === 'character') { alert('不能复制角色。'); return; }

    clipboard = {
        name: selectedObject.name, type: selectedObject.type, textureSrc: getFrontTextureSrc(selectedObject.mesh),
        position: selectedObject.mesh.position.clone(), quaternion: selectedObject.mesh.quaternion.clone(), scale: selectedObject.mesh.scale.clone()
    };
    document.getElementById('paste-object-btn').style.display = 'inline-block';
    alert('物体已复制。');
}

function pasteObject() {
    if (!clipboard || !activeKeyframeId) { alert('剪贴板为空或未选择关键帧。'); return; }

    let newName = clipboard.name;
    if (managedObjects.some(o => o.mesh.visible && o.name === newName)) { newName = '物体' + objectIdCounter++; }

    const newGroup = createBoxGroup(clipboard.textureSrc);
    newGroup.name = newName;
    newGroup.position.copy(clipboard.position);
    newGroup.position.x += 0.5; newGroup.position.z += 0.5;
    newGroup.quaternion.copy(clipboard.quaternion);
    newGroup.scale.copy(clipboard.scale);
    scene.add(newGroup);

    const newObject = { id: 'obj_' + Date.now(), name: newName, type: clipboard.type, mesh: newGroup };
    managedObjects.push(newObject);
    selectObject(newObject);
}

function getPlacementPosition() {
    const maxDistance = 30;
    raycaster.setFromCamera({ x: 0, y: 0 }, camera);
    const objectsToIntersect = managedObjects.filter(o => o.id !== 'character' && o.mesh.visible).map(o => o.mesh);
    const floor = scene.getObjectByName('ground_floor');
    if (floor) objectsToIntersect.push(floor);

    const intersects = raycaster.intersectObjects(objectsToIntersect, true);
    if (intersects.length > 0 && intersects[0].distance < maxDistance) {
        return { position: intersects[0].point, intersectedObject: intersects[0].object };
    }
    return { position: raycaster.ray.at(maxDistance, new THREE.Vector3()), intersectedObject: null };
}

function selectObject(objectWrapper) {
    if (selectedObject === objectWrapper) return;
    selectedObject = objectWrapper;

    const transformButtons = document.querySelectorAll('.transform-mode-btn');
    const separator = document.getElementById('transform-controls-separator');
    if (objectWrapper) {
        transformControls.attach(objectWrapper.mesh);
        transformButtons.forEach(btn => btn.style.display = 'inline-block');
        if (separator) separator.style.display = 'inline-block';
        transformControls.setMode('translate');
    } else {
        transformControls.detach();
        transformButtons.forEach(btn => btn.style.display = 'none');
        if (separator) separator.style.display = 'none';
    }

    const isPrimitive = objectWrapper && objectWrapper.type === 'primitive';
    document.getElementById('delete-object-btn').style.display = isPrimitive ? 'inline-block' : 'none';
    document.getElementById('copy-object-btn').style.display = isPrimitive ? 'inline-block' : 'none';
    document.getElementById('paste-object-btn').style.display = clipboard ? 'inline-block' : 'none';

    updateEditPanel();
}

// ======================================================
// 核心架构：保存与更新关键帧数据
// ======================================================

function addKeyframe() {
    if (managedObjects.length === 0) return;

    const id = Date.now();
    const prevKeyframe = keyframes.length > 0 ? keyframes[keyframes.length - 1] : null;
    camera.updateMatrixWorld();
    const camDir = new THREE.Vector3();
    camera.getWorldDirection(camDir);

    const newKeyframe = {
        id: id,
        cameraTransitionFromPrev: prevKeyframe ? (prevKeyframe.cameraTransitionFromPrev || '') : '',
        sceneEnvDesc: prevKeyframe ? (prevKeyframe.sceneEnvDesc || '') : '',
        cameraPitch: getCameraPitch(camera),
        cameraDirection: [
            Math.round(camDir.x * 100) / 100, Math.round(camDir.y * 100) / 100, Math.round(camDir.z * 100) / 100
        ],
        cameraState: {
            position: camera.position.clone(), quaternion: camera.quaternion.clone(), target: orbitcontrols.target.clone(),
        },
        objectStates: managedObjects.filter(obj => obj.id === 'character' || obj.mesh.visible).map(obj => {
            const prevObjState = prevKeyframe ? prevKeyframe.objectStates.find(os => os.id === obj.id) : null;

            const advancedAngles = getAdvancedAngles(obj.mesh, camera);

            const state = {
                id: obj.id,
                position: obj.type === 'character' ? CharacterBody.position.clone() : obj.mesh.position.clone(),
                quaternion: obj.mesh.quaternion.clone(),
                scale: obj.mesh.scale.clone(),
                transitionFromPrev: '',
                screenData: getScreenData(obj.mesh, camera),
                // --- 保存核心的六轴角度 ---
                worldRotation: advancedAngles.worldRotation,
                relativeRotation: advancedAngles.relativeRotation
            };

            if (obj.type === 'character') {
                state.animation = obj.controls.currentAction;
            } else {
                state.staticState = prevObjState ? prevObjState.staticState : '一个物体';
                const textureSrc = getFrontTextureSrc(obj.mesh);
                if (textureSrc) state.textureSrc = textureSrc;
            }
            return state;
        }),
    };

    keyframes.push(newKeyframe);
    activeKeyframeId = id;
    orbitcontrols.enabled = true; orbitcontrols.enablePan = true; orbitcontrols.enableZoom = true;
    document.getElementById('edit-panel').style.display = 'block';

    renderTimeline(); updateEditPanel(); updateCameraPanel(); updateEnvPanel();
}

function updateKeyframeFromScene() {
    if (!activeKeyframeId) { alert('没有选中的关键帧。'); return; }
    const keyframe = keyframes.find(kf => kf.id === activeKeyframeId);
    if (!keyframe) return;

    camera.updateMatrixWorld();
    const camDir = new THREE.Vector3();
    camera.getWorldDirection(camDir);

    keyframe.cameraPitch = getCameraPitch(camera);
    keyframe.cameraDirection = [
        Math.round(camDir.x * 100) / 100, Math.round(camDir.y * 100) / 100, Math.round(camDir.z * 100) / 100
    ];
    keyframe.cameraState = { position: camera.position.clone(), quaternion: camera.quaternion.clone(), target: orbitcontrols.target.clone() };

    const newObjectStates = [];
    managedObjects.forEach(obj => {
        if (obj.mesh.visible) {
            const oldState = keyframe.objectStates.find(os => os.id === obj.id);
            const advancedAngles = getAdvancedAngles(obj.mesh, camera);

            const newState = {
                id: obj.id,
                position: obj.type === 'character' ? CharacterBody.position.clone() : obj.mesh.position.clone(),
                quaternion: obj.mesh.quaternion.clone(),
                scale: obj.mesh.scale.clone(),
                transitionFromPrev: oldState ? oldState.transitionFromPrev : '',
                screenData: getScreenData(obj.mesh, camera),
                worldRotation: advancedAngles.worldRotation,
                relativeRotation: advancedAngles.relativeRotation
            };

            if (obj.type === 'character') {
                newState.animation = obj.controls.currentAction;
            } else {
                newState.staticState = oldState ? oldState.staticState : '一个物体';
                if (obj._tempState) {
                    newState.staticState = obj._tempState.staticState || newState.staticState;
                    newState.transitionFromPrev = obj._tempState.transitionFromPrev || '';
                }
                const textureSrc = getFrontTextureSrc(obj.mesh);
                if (textureSrc) newState.textureSrc = textureSrc;
                if (selectedObject && selectedObject.id === obj.id && document.getElementById('static-desc')) {
                    newState.staticState = document.getElementById('static-desc').value;
                }
            }
            newObjectStates.push(newState);
        }
    });

    keyframe.objectStates = newObjectStates;
    stagedDeletes.clear();

    const allReferencedIds = new Set();
    keyframes.forEach(kf => kf.objectStates.forEach(os => allReferencedIds.add(os.id)));
    const orphanedObjects = managedObjects.filter(obj => obj.id !== 'character' && !allReferencedIds.has(obj.id));
    orphanedObjects.forEach(orphan => { scene.remove(orphan.mesh); disposeBoxGroup(orphan.mesh); });
    managedObjects = managedObjects.filter(obj => obj.id === 'character' || allReferencedIds.has(obj.id));

    renderTimeline();
}

function renderTimeline() {
    const keyframesBar = document.getElementById('keyframes-bar');
    keyframesBar.innerHTML = '';

    keyframes.forEach((kf, index) => {
        const kfElement = document.createElement('div');
        kfElement.className = 'keyframe-card';
        kfElement.innerHTML = `<span>关键帧 ${index + 1}</span>`;
        kfElement.style.cssText = `display:flex; flex-direction:column; align-items:center; justify-content:center; padding:5px; width:80px; height:60px; background-color:#2d3748; border:2px solid ${kf.id === activeKeyframeId ? 'cyan' : '#718096'}; color:white; border-radius:4px; cursor:pointer; flex-shrink:0; position:relative;`;
        kfElement.onclick = () => onKeyframeClick(kf.id);

        const deleteBtn = document.createElement('button');
        deleteBtn.textContent = 'X'; deleteBtn.className = 'keyframe-delete-btn';
        deleteBtn.style.cssText = 'position:absolute; top:-10px; right:-10px; background:red; color:white; border:none; border-radius:50%; width:20px; height:20px; line-height:20px; text-align:center; cursor:pointer;';
        deleteBtn.onclick = (e) => { e.stopPropagation(); deleteKeyframe(kf.id); };
        kfElement.appendChild(deleteBtn);
        keyframesBar.appendChild(kfElement);
    });
}

function deleteKeyframe(id) {
    const index = keyframes.findIndex(kf => kf.id === id);
    if (index === -1) return;
    keyframes.splice(index, 1);
    if (activeKeyframeId === id) {
        if (keyframes.length > 0) onKeyframeClick(keyframes[Math.max(0, index - 1)].id);
        else switchToFreeView();
    }
    renderTimeline();
}

function onKeyframeClick(id) {
    selectObject(null); stagedDeletes.clear();
    const keyframe = keyframes.find(kf => kf.id === id);
    if (keyframe) switchToKeyframeView(keyframe);
    updateEditPanel(); updateCameraPanel(); updateEnvPanel(); renderTimeline();
}

function switchToKeyframeView(keyframe) {
    activeKeyframeId = keyframe.id;
    orbitcontrols.enabled = true; orbitcontrols.enablePan = true; orbitcontrols.enableZoom = true;

    _pendingCameraRestore = { position: keyframe.cameraState.position.clone(), quaternion: keyframe.cameraState.quaternion.clone(), target: keyframe.cameraState.target.clone() };
    document.getElementById('edit-panel').style.display = 'block';

    managedObjects.forEach(obj => {
        const objectState = keyframe.objectStates.find(os => os.id === obj.id);
        if (objectState && !stagedDeletes.has(obj.id)) {
            obj.mesh.visible = true;
            if (obj.type === 'character') {
                CharacterBody.position.copy(objectState.position);
                CharacterBody.velocity.set(0, 0, 0); CharacterBody.angularVelocity.set(0, 0, 0);
                obj.mesh.quaternion.copy(objectState.quaternion);
                obj.controls.playAnimation(objectState.animation);
            } else {
                obj.mesh.position.copy(objectState.position);
                obj.mesh.quaternion.copy(objectState.quaternion);
                if (objectState.scale) obj.mesh.scale.copy(objectState.scale);
                if (objectState.textureSrc) {
                    if (getFrontTextureSrc(obj.mesh) !== objectState.textureSrc) applyTextureToFront(obj.mesh, objectState.textureSrc);
                } else { clearFrontTexture(obj.mesh); }
            }
        } else { obj.mesh.visible = false; }
    });
    updateEditPanel();
}

function switchToFreeView() {
    activeKeyframeId = null; orbitcontrols.enablePan = false; orbitcontrols.enableZoom = false; selectObject(null);
    document.getElementById('edit-panel').style.display = 'none'; renderTimeline();
}

function updateEditPanel() {
    const panelContent = document.getElementById('edit-panel-content');
    const panel = document.getElementById('edit-panel');
    if (!selectedObject) { panel.style.display = 'none'; return; }
    panel.style.display = 'block';

    let objectState = null, isUnsaved = false;
    if (activeKeyframeId) {
        const kf = keyframes.find(k => k.id === activeKeyframeId);
        if (kf) objectState = kf.objectStates.find(os => os.id === selectedObject.id);
    }
    if (!objectState) {
        isUnsaved = true;
        objectState = {
            id: selectedObject.id, position: selectedObject.mesh.position.clone(), quaternion: selectedObject.mesh.quaternion.clone(), scale: selectedObject.mesh.scale.clone(), transitionFromPrev: '', staticState: '一个物体', textureSrc: getFrontTextureSrc(selectedObject.mesh) || null, animation: selectedObject.type === 'character' ? (selectedObject.controls ? selectedObject.controls.currentAction : '') : undefined,
        };
        selectedObject._tempState = objectState;
    } else { selectedObject._tempState = null; }

    if (!objectState.hasOwnProperty('transitionFromPrev')) objectState.transitionFromPrev = '';

    const objectName = selectedObject.type === 'character' ? '角色' : selectedObject.name;
    let html = `<h4 style="margin:0 0 8px 0;">正在编辑: ${objectName}</h4>`;
    if (isUnsaved) html += `<div style="font-size:11px;color:#f0a040;margin-bottom:8px;">⚠ 此物体尚未保存到关键帧</div>`;
    html += '<h5 style="margin:6px 0 4px 0;">静止状态</h5>';

    if (selectedObject.type === 'character') {
        html += '<label for="anim-select">动画: </label><select id="anim-select">';
        allAnimations.forEach(name => { html += `<option value="${name}" ${name === objectState.animation ? 'selected' : ''}>${name}</option>`; });
        html += '</select>';
    } else {
        html += `<label for="object-name-input">名称: </label><input type="text" id="object-name-input" value="${objectName}" style="width: 90%;"><br><br>`;
        html += `<label for="static-desc">状态描述: </label><input type="text" id="static-desc" value="${objectState.staticState || ''}" style="width: 90%;"><br><br>`;
        html += '<label for="texture-upload">正面贴图: </label><input type="file" id="texture-upload" accept="image/*">';
        if (objectState.textureSrc) { html += `<div style="margin-top:6px;font-size:12px;color:#aef;">✔ 已设置贴图</div><button id="clear-texture-btn" style="margin-top:4px;padding:3px 8px;font-size:12px;">清除贴图</button>`; }
    }

    html += '<hr><h5 style="margin:6px 0 4px 0;">从上一帧的过渡</h5><label for="transition-from-prev-desc">过渡描述（实时写入）: </label>';
    html += `<textarea id="transition-from-prev-desc" placeholder="例如 '快速跑过去'" style="width: 90%; height: 50px;">${objectState.transitionFromPrev || ''}</textarea>`;
    panelContent.innerHTML = html;

    document.getElementById('transition-from-prev-desc').oninput = (e) => { objectState.transitionFromPrev = e.target.value; };
    if (selectedObject.type === 'character') {
        document.getElementById('anim-select').onchange = (e) => { selectedObject.controls.playAnimation(e.target.value); objectState.animation = e.target.value; };
    } else {
        const nameInput = document.getElementById('object-name-input');
        nameInput.oninput = (e) => {
            const newName = e.target.value.trim();
            if (!newName || managedObjects.some(o => o.id !== selectedObject.id && o.mesh.visible && o.name === newName)) { nameInput.style.border = '1px solid red'; return; }
            nameInput.style.border = ''; selectedObject.name = newName; selectedObject.mesh.name = newName;
            document.querySelector('#edit-panel h4').textContent = `正在编辑: ${newName}`;
        };
        document.getElementById('static-desc').oninput = (e) => { objectState.staticState = e.target.value; };
        document.getElementById('texture-upload').onchange = (e) => {
            if (e.target.files[0]) {
                const reader = new FileReader();
                reader.onload = (event) => { applyTextureToFront(selectedObject.mesh, event.target.result); objectState.textureSrc = event.target.result; updateEditPanel(); };
                reader.readAsDataURL(e.target.files[0]);
            }
        };
        const clearBtn = document.getElementById('clear-texture-btn');
        if (clearBtn) clearBtn.onclick = () => { clearFrontTexture(selectedObject.mesh); objectState.textureSrc = null; updateEditPanel(); };
    }
}

function updateCameraPanel() {
    const content = document.getElementById('camera-panel-content');
    if (!content) return;
    if (!activeKeyframeId) { content.innerHTML = '<span style="color:#666;">请先选中一个关键帧。</span>'; return; }

    const keyframe = keyframes.find(kf => kf.id === activeKeyframeId);
    if (!keyframe) return;
    if (!keyframe.hasOwnProperty('cameraTransitionFromPrev')) keyframe.cameraTransitionFromPrev = '';

    const kfIndex = keyframes.indexOf(keyframe);
    const label = kfIndex === 0 ? '开场描述' : `帧${kfIndex} → 帧${kfIndex + 1}`;
    content.innerHTML = `<span style="color:#888;font-size:11px;">${label}</span><br><textarea id="cam-transition-desc" placeholder="例如：镜头缓慢推近" style="width:100%;height:52px;margin-top:4px;background:#1e1e1e;color:white;border:1px solid #555;border-radius:4px;padding:4px;font-size:12px;resize:none;box-sizing:border-box;">${keyframe.cameraTransitionFromPrev || ''}</textarea>`;
    document.getElementById('cam-transition-desc').oninput = (e) => { keyframe.cameraTransitionFromPrev = e.target.value; };
}

function updateEnvPanel() {
    const content = document.getElementById('env-panel-content');
    if (!content) return;
    if (!activeKeyframeId) { content.innerHTML = '<span style="color:#666;">请先选中一个关键帧。</span>'; return; }

    const keyframe = keyframes.find(kf => kf.id === activeKeyframeId);
    if (!keyframe) return;
    if (!keyframe.hasOwnProperty('sceneEnvDesc')) keyframe.sceneEnvDesc = '';

    content.innerHTML = `<span style="color:#888;font-size:11px;">关键帧 ${keyframes.indexOf(keyframe) + 1} 的环境</span><br><textarea id="env-desc-input" placeholder="例如：夕阳下的草地" style="width:100%;height:52px;margin-top:4px;background:#1e1e1e;color:white;border:1px solid #555;border-radius:4px;padding:4px;font-size:12px;resize:none;box-sizing:border-box;">${keyframe.sceneEnvDesc || ''}</textarea>`;
    document.getElementById('env-desc-input').oninput = (e) => { keyframe.sceneEnvDesc = e.target.value; };
}

// ======================================================
// 🧠 生成给 LLM 的 6 轴完备数据
// ======================================================

// ======================================================
// 🧠 终极满血版：生成给 LLM 的全维数据 (15项数据)
// ======================================================
function generatePrompt() {
    if (keyframes.length === 0) { 
        alert("请先添加至少一个关键帧。"); 
        return; 
    }

    const payloadForLLM = keyframes.map((kf, index) => {
        // --- 宏观层面：场景与摄像机全局状态 (6项) ---
        const frameData = {
            frameIndex: index + 1,
            environment: kf.sceneEnvDesc || "",
            cameraTransition: kf.cameraTransitionFromPrev || "静止",
            
            // ✅ 完美补回：宏观摄像机坐标，用于判断整体空间跨度
            camera3DPosition: [
                Math.round(kf.cameraState.position.x * 10) / 10,
                Math.round(kf.cameraState.position.y * 10) / 10,
                Math.round(kf.cameraState.position.z * 10) / 10
            ],
            // ✅ 完美补回：宏观摄像机朝向向量
            cameraDirection: kf.cameraDirection,
            
            cameraPitch: kf.cameraPitch,
            objects: []
        };

        kf.objectStates.forEach(state => {
            const obj = managedObjects.find(o => o.id === state.id);
            // 过滤掉虚拟角色，只描述场景内的有效物体
            if (obj && obj.id !== 'character') {
                // --- 微观层面：场景内物体的深度状态 (9项) ---
                frameData.objects.push({
                    name: obj.name || 'Object',
                    worldPosition: [
                        Math.round(state.position.x * 10) / 10,
                        Math.round(state.position.y * 10) / 10,
                        Math.round(state.position.z * 10) / 10
                    ],
                    screenData: state.screenData,
                    
                    // 🚀 核心杀手锏：绝对三轴与相对观察角
                    worldRotation: state.worldRotation,
                    relativeRotation: state.relativeRotation,
                    
                    scale: [
                        Math.round((state.scale ? state.scale.x : 1) * 10) / 10,
                        Math.round((state.scale ? state.scale.y : 1) * 10) / 10,
                        Math.round((state.scale ? state.scale.z : 1) * 10) / 10
                    ],
                    staticState: state.staticState || "",
                    animation: state.animation || "",
                    actionTransition: state.transitionFromPrev || ""
                });
            }
        });
        return frameData;
    });

    const jsonString = JSON.stringify(payloadForLLM, null, 2);
    console.log('[发给 LLM 的终极 15 项全维 JSON 数据]\n' + jsonString);

    const apiKey = localStorage.getItem('gemini_api_key') || '';
    if (!apiKey) {
        alert("请先配置 Gemini API Key！发给大模型的 JSON 数据已打印在控制台，按 F12 查看。");
        return;
    }

    // 动态注入 Template，彻底避免 ReferenceError
    const fullPrompt = VIDEO_PROMPT_TEMPLATE.replace('{scenes}', jsonString);

    // 按钮状态更新为“生成中…”
    const origText = '生成视频提示词';
    let genBtn = null;
    document.querySelectorAll('button').forEach(b => { 
        if (b.textContent === origText) genBtn = b; 
    });
    
    if (genBtn) { 
        genBtn.textContent = '生成中…'; 
        genBtn.disabled = true; 
    }

    // 调用大模型 API
    callGemini(fullPrompt).then(result => {
        if (genBtn) { 
            genBtn.textContent = origText; 
            genBtn.disabled = false; 
        }
        if (result) {
            console.log('[LLM 翻译生成的最终英文 Prompt]\n' + result);
            lastGeneratedPrompt = result;
            lastGeneratedJSON = jsonString;
            showPromptOutput(result, jsonString);
        }
    });
}

function showPromptOutput(prompt, json) {
    document.getElementById('final-prompt-output').value = prompt;
    document.getElementById('raw-json-output').value = json;
    document.getElementById('prompt-output-modal').style.display = 'block';
}

// ======================================================
// SETTINGS — Gemini via OpenAI-compatible API
// ======================================================
const STORAGE_KEY_API_URL = 'gemini_api_url';
const STORAGE_KEY_API_KEY = 'gemini_api_key';
const STORAGE_KEY_MODEL = 'gemini_model_name';
const DEFAULT_API_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/';
const DEFAULT_MODEL = 'gemini-2.0-flash';

function initSettings() {
    const toggleBtn = document.getElementById('toggleSettingsButton');
    const settingsWin = document.getElementById('settingsWindow');
    const saveBtn = document.getElementById('saveSettings');
    const apiUrlInput = document.getElementById('apiUrl');
    const apiKeyInput = document.getElementById('apiKey');
    const modelInput = document.getElementById('modelName');

    if (!toggleBtn || !settingsWin) return;
    apiUrlInput.value = localStorage.getItem(STORAGE_KEY_API_URL) || DEFAULT_API_URL;
    apiKeyInput.value = localStorage.getItem(STORAGE_KEY_API_KEY) || '';
    modelInput.value = localStorage.getItem(STORAGE_KEY_MODEL) || DEFAULT_MODEL;

    toggleBtn.addEventListener('click', (e) => { e.stopPropagation(); settingsWin.style.display = settingsWin.style.display === 'none' ? 'block' : 'none'; });
    saveBtn.addEventListener('click', () => {
        const url = apiUrlInput.value.trim(), key = apiKeyInput.value.trim(), model = modelInput.value.trim();
        if (!key || !model) { alert('请填写 API Key 和 Model Name。'); return; }
        localStorage.setItem(STORAGE_KEY_API_URL, url || DEFAULT_API_URL); localStorage.setItem(STORAGE_KEY_API_KEY, key); localStorage.setItem(STORAGE_KEY_MODEL, model || DEFAULT_MODEL);
        settingsWin.style.display = 'none'; alert('设置已保存。');
    });
    document.addEventListener('pointerdown', (e) => {
        if (settingsWin.style.display !== 'none' && !settingsWin.contains(e.target) && e.target !== toggleBtn) settingsWin.style.display = 'none';
    });
}

async function callGemini(userMessage, systemPrompt = '') {
    const apiUrl = localStorage.getItem(STORAGE_KEY_API_URL) || DEFAULT_API_URL;
    const apiKey = localStorage.getItem(STORAGE_KEY_API_KEY) || '';
    const model = localStorage.getItem(STORAGE_KEY_MODEL) || DEFAULT_MODEL;

    if (!apiKey) { alert('请先在 Settings 中填写 Gemini API Key。'); return null; }

    const endpoint = (apiUrl.endsWith('/') ? apiUrl : apiUrl + '/') + 'chat/completions';
    const messages = systemPrompt ? [{ role: 'system', content: systemPrompt }, { role: 'user', content: userMessage }] : [{ role: 'user', content: userMessage }];

    try {
        const res = await fetch(endpoint, {
            method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` }, body: JSON.stringify({ model, messages }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
        return (await res.json()).choices?.[0]?.message?.content ?? '';
    } catch (e) { console.error(e); alert('调用失败：' + e.message); return null; }
}
