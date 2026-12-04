// ================= 설정값 =================
// 출발 장소: 서울대학교 관악캠퍼스 정문 좌표
const START_LAT = 37.466630;
const START_LNG = 126.948333;
const START_PLACE_NAME = "서울대학교 관악캠퍼스 정문";
const START_PAN = 160;

// 붓질(선) 스타일 설정
const BRUSH_COLOR = "#d9483b"; // 선 색상 (원하는 색상 코드로 변경 가능)
const MIN_WEIGHT = 2;          // 빠르게 지나갈 때 최소 굵기 (px)
const MAX_WEIGHT = 8;         // 오래 머무를 때 최대 굵기 (px)
const MAX_DWELL_SEC = 6;      // 이 시간(초) 이상 머무르면 최대 굵기 적용

// ================= 화면 및 버튼 요소 =================
const screens = {
  intro: document.getElementById("screen-intro"),
  walk: document.getElementById("screen-walk"),
  result: document.getElementById("screen-result"),
};

const btnStart = document.getElementById("btn-start");
const btnFinish = document.getElementById("btn-finish");
const btnSave = document.getElementById("btn-save");
const btnRestart = document.getElementById("btn-restart");

const statMovesEl = document.getElementById("stat-moves");
const statDistanceEl = document.getElementById("stat-distance");

// ================= 카카오 지도/로드뷰 변수 =================
let roadview = null;
let roadviewClient = null;
let minimap = null;
let resultMap = null;
let isWalkInitialized = false;

// ================= 산책 기록 데이터 =================
let pathSegments = [];           // 각 이동 구간의 좌표·굵기·거리 기록
let minimapPolylines = [];       // 미니맵에 그려진 선 객체 목록
let resultPolylines = [];        // 결과 지도에 그려진 선 객체 목록
let lastPosition = null;         // 직전 위치 좌표
let lastMoveTime = null;         // 직전 위치에 도착한 시각 (ms)
let totalMoves = 0;              // 총 이동 횟수
let totalDistance = 0;           // 총 이동 거리 (m)
let isWaitingForStartPos = true; // 출발 위치 세팅 중에는 선을 그리지 않도록 막는 표시

// 원하는 화면만 보여주는 함수
function showScreen(targetKey) {
  Object.values(screens).forEach((screen) => {
    screen.classList.remove("active");
  });
  screens[targetKey].classList.add("active");
}

// 거리(m)를 보기 좋은 문자열로 바꾸는 함수 (예: 342m / 1.24km)
function formatDistance(meters) {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(2)}km`;
  }
  return `${Math.round(meters)}m`;
}

// 산책 기록과 지도의 선을 모두 초기화하는 함수
function resetWalkData() {
  minimapPolylines.forEach((line) => line.setMap(null));
  minimapPolylines = [];

  resultPolylines.forEach((line) => line.setMap(null));
  resultPolylines = [];

  pathSegments = [];
  lastPosition = null;
  lastMoveTime = null;
  totalMoves = 0;
  totalDistance = 0;
  isWaitingForStartPos = true;
}

// 머문 시간(ms)을 선 굵기(px)로 변환하는 함수
function calculateStrokeWeight(dwellMs) {
  const dwellSec = dwellMs / 1000;
  const ratio = Math.min(Math.max((dwellSec - 0.8) / (MAX_DWELL_SEC - 0.8), 0), 1);
  return Number((MIN_WEIGHT + ratio * (MAX_WEIGHT - MIN_WEIGHT)).toFixed(1));
}

// 로드뷰 위치가 바뀔 때 실행되는 핵심 함수
function handlePositionChanged() {
  const currentPos = roadview.getPosition();
  minimap.setCenter(currentPos);

  if (isWaitingForStartPos || !lastPosition) {
    lastPosition = currentPos;
    lastMoveTime = Date.now();
    isWaitingForStartPos = false;
    roadview.setViewpoint({ pan: START_PAN, tilt: 0, zoom: 0 });
    return;
  }

  const now = Date.now();
  const dwellMs = now - lastMoveTime;
  const strokeWeight = calculateStrokeWeight(dwellMs);

  const segmentLine = new kakao.maps.Polyline({
    path: [lastPosition, currentPos],
    strokeWeight: strokeWeight,
    strokeColor: BRUSH_COLOR,
    strokeOpacity: 0.85,
    strokeStyle: "solid",
  });

  const segmentDist = segmentLine.getLength();

  // 중복 이벤트(0.5m 미만) 무시
  if (segmentDist < 0.5) {
    return;
  }

  segmentLine.setMap(minimap);
  minimapPolylines.push(segmentLine);

  pathSegments.push({
    from: lastPosition,
    to: currentPos,
    dwellMs: dwellMs,
    weight: strokeWeight,
    distance: segmentDist,
  });

  totalMoves += 1;
  totalDistance += segmentDist;

  lastPosition = currentPos;
  lastMoveTime = now;
}

// ================= 2. 로드뷰 화면 초기화 =================
function initWalkScreen() {
  if (typeof kakao === "undefined" || !kakao.maps) {
    alert(
      "카카오맵 API를 불러오지 못했습니다.\nindex.html의 JavaScript 키, 도메인 등록, 카카오맵 사용 설정(ON)을 확인해 주세요."
    );
    return;
  }

  resetWalkData();
  const startPosition = new kakao.maps.LatLng(START_LAT, START_LNG);

  if (isWalkInitialized) {
    minimap.relayout();
    moveRoadviewTo(startPosition);
    return;
  }

  const minimapContainer = document.getElementById("minimap");
  minimap = new kakao.maps.Map(minimapContainer, {
    center: startPosition,
    level: 3,
    draggable: false,
  });

  const roadviewContainer = document.getElementById("roadview");
  roadview = new kakao.maps.Roadview(roadviewContainer);
  roadviewClient = new kakao.maps.RoadviewClient();

  kakao.maps.event.addListener(roadview, "init", () => {
    const currentPos = roadview.getPosition();
    minimap.setCenter(currentPos);
    lastPosition = currentPos;
    lastMoveTime = Date.now();
    isWaitingForStartPos = false;
    roadview.setViewpoint({ pan: START_PAN, tilt: 0, zoom: 0 });
  });

  kakao.maps.event.addListener(roadview, "position_changed", handlePositionChanged);

  moveRoadviewTo(startPosition);
  isWalkInitialized = true;
}

function moveRoadviewTo(position) {
  roadviewClient.getNearestPanoId(position, 100, (panoId) => {
    if (!panoId) {
      alert("지정한 출발 위치 근처에서 로드뷰를 찾지 못했습니다.");
      return;
    }

    if (isWalkInitialized && roadview.getPanoId() === panoId) {
      const currentPos = roadview.getPosition();
      minimap.setCenter(currentPos);
      lastPosition = currentPos;
      lastMoveTime = Date.now();
      isWaitingForStartPos = false;
      roadview.setViewpoint({ pan: START_PAN, tilt: 0, zoom: 0 });
      return;
    }

    roadview.setPanoId(panoId, position);
    minimap.setCenter(position);
  });
}

// ================= 3. 결과 화면 지도 및 통계 표시 =================
function showResultScreen() {
  showScreen("result");

  // 통계 숫자 업데이트
  statMovesEl.textContent = `${totalMoves}회`;
  statDistanceEl.textContent = formatDistance(totalDistance);

  const fallbackCenter = lastPosition || new kakao.maps.LatLng(START_LAT, START_LNG);

  // 결과 지도가 처음이면 생성, 이미 있으면 크기 재정렬
  if (!resultMap) {
    const resultMapContainer = document.getElementById("result-map");
    resultMap = new kakao.maps.Map(resultMapContainer, {
      center: fallbackCenter,
      level: 3,
    });
  } else {
    resultMap.relayout();
  }

  // 이전 결과 선 제거
  resultPolylines.forEach((line) => line.setMap(null));
  resultPolylines = [];

  // 이동한 경로가 없는 경우 출발 위치만 표시
  if (pathSegments.length === 0) {
    resultMap.setCenter(fallbackCenter);
    resultMap.setLevel(3);
    return;
  }

  // 전체 경로를 결과 지도에 다시 그리고 한눈에 들어오도록 영역(Bounds) 계산
  const bounds = new kakao.maps.LatLngBounds();

  pathSegments.forEach((seg) => {
    const line = new kakao.maps.Polyline({
      path: [seg.from, seg.to],
      strokeWeight: seg.weight,
      strokeColor: BRUSH_COLOR,
      strokeOpacity: 0.9,
      strokeStyle: "solid",
    });
    line.setMap(resultMap);
    resultPolylines.push(line);

    bounds.extend(seg.from);
    bounds.extend(seg.to);
  });

  // 하단 패널에 가리지 않도록 아래쪽 여백(140px)을 넉넉히 주어 자동 배율 조정
  resultMap.setBounds(bounds, 80, 80, 140, 80);
}

// ================= 4. 경로 그림을 PNG 파일로 저장 =================
function exportArtworkAsPNG() {
  if (pathSegments.length === 0) {
    alert("아직 그려진 이동 경로가 없습니다. 로드뷰에서 먼저 산책해 보세요!");
    return;
  }

  const width = 1600;
  const height = 1200;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  // 1) 도화지 느낌의 따뜻한 미색 배경 채우기
  ctx.fillStyle = "#f6f3ec";
  ctx.fillRect(0, 0, width, height);

  // 2) 은은한 지도 격자 무늬 그리기
  ctx.strokeStyle = "rgba(31, 35, 40, 0.05)";
  ctx.lineWidth = 1;
  const gridGap = 80;
  for (let x = gridGap; x < width; x += gridGap) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = gridGap; y < height; y += gridGap) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // 3) 모든 좌표의 최소/최대 위도·경도 구하기
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;

  pathSegments.forEach((seg) => {
    [seg.from, seg.to].forEach((pt) => {
      const lat = pt.getLat();
      const lng = pt.getLng();
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    });
  });

  // 위도에 따른 동서 거리 비율 보정 (그림이 찌그러지지 않게)
  const midLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
  const lngScaleFactor = Math.cos(midLatRad);

  const rawWidth = Math.max((maxLng - minLng) * lngScaleFactor, 0.0001);
  const rawHeight = Math.max(maxLat - minLat, 0.0001);

  // 그림이 그려질 여백 영역 설정 (하단은 작품 캡션 공간 확보)
  const padX = 160;
  const padTop = 140;
  const padBottom = 220;
  const drawW = width - padX * 2;
  const drawH = height - padTop - padBottom;

  const scale = Math.min(drawW / rawWidth, drawH / rawHeight);
  const offsetX = padX + (drawW - rawWidth * scale) / 2;
  const offsetY = padTop + (drawH - rawHeight * scale) / 2;

  // 위도·경도를 캔버스 픽셀(x, y)로 변환하는 함수
  function toCanvasPoint(latLng) {
    const x = offsetX + (latLng.getLng() - minLng) * lngScaleFactor * scale;
    const y = offsetY + (maxLat - latLng.getLat()) * scale;
    return { x, y };
  }

  // 4) 기록된 선 굵기 그대로 붓질 그리기
  ctx.strokeStyle = BRUSH_COLOR;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  pathSegments.forEach((seg) => {
    const p1 = toCanvasPoint(seg.from);
    const p2 = toCanvasPoint(seg.to);

    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineWidth = seg.weight * 1.5; // 고해상도 캔버스에 맞춰 비례 확대
    ctx.globalAlpha = 0.88;
    ctx.stroke();
  });

  // 5) 출발점(흰 원)과 도착점(검은 원) 표시
  ctx.globalAlpha = 1.0;
  const startPt = toCanvasPoint(pathSegments[0].from);
  const endPt = toCanvasPoint(pathSegments[pathSegments.length - 1].to);

  ctx.beginPath();
  ctx.arc(startPt.x, startPt.y, 10, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#1f2328";
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(endPt.x, endPt.y, 10, 0, Math.PI * 2);
  ctx.fillStyle = "#1f2328";
  ctx.fill();

  // 6) 하단 전시 캡션(제목 · 출발지 · 통계 · 날짜) 추가
  const today = new Date();
  const dateStr = `${today.getFullYear()}.${String(today.getMonth() + 1).padStart(
    2,
    "0"
  )}.${String(today.getDate()).padStart(2, "0")}`;

  ctx.fillStyle = "#1f2328";
  ctx.font = "bold 36px sans-serif";
  ctx.fillText("지도 위의 산책 — Roadview Drawing", 100, height - 110);

  ctx.fillStyle = "#5a5346";
  ctx.font = "24px sans-serif";
  ctx.fillText(
    `${START_PLACE_NAME}  |  총 이동 ${totalMoves}회  |  총 거리 ${formatDistance(
      totalDistance
    )}  |  ${dateStr}`,
    100,
    height - 64
  );

  // 7) PNG 파일 자동 다운로드
  const link = document.createElement("a");
  link.download = `roadview-drawing-${today.getTime()}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
}

// ================= 버튼 이벤트 연결 =================

// 1. 시작 화면 -> 로드뷰 화면
btnStart.addEventListener("click", () => {
  showScreen("walk");
  initWalkScreen();
});

// 2. 로드뷰 화면 -> 결과 화면
btnFinish.addEventListener("click", () => {
  showResultScreen();
});

// 3. 결과 화면 -> 다시 걷기
btnRestart.addEventListener("click", () => {
  showScreen("walk");
  initWalkScreen();
});

// 4. PNG로 저장하기
btnSave.addEventListener("click", () => {
  exportArtworkAsPNG();
});

// 4. PNG로 저장하기
btnSave.addEventListener("click", () => {
  exportArtworkAsPNG();
});
