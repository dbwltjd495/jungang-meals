const SCHOOL = { officeCode: "C10", schoolCode: "7150107", name: "부산중앙고등학교" };

const API_URL = "https://open.neis.go.kr/hub/mealServiceDietInfo";
const MEALS = [{ code: "1", name: "조식" }, { code: "2", name: "중식" }, { code: "3", name: "석식" }];
const ALLERGENS = [null, "난류", "우유", "메밀", "땅콩", "대두", "밀", "고등어", "게", "새우", "돼지고기", "복숭아", "토마토", "아황산류", "호두", "닭고기", "쇠고기", "오징어", "조개류", "잣"];
const ALLERGY_STORAGE_NAME = "jungang.meal.allergies";
let selectedAllergies = new Set();
let lastMealRender = { rows: [], message: "급식 정보를 불러오는 중입니다.", isSample: false };
try {
  const stored = JSON.parse(localStorage.getItem(ALLERGY_STORAGE_NAME) || "[]");
  if (Array.isArray(stored)) selectedAllergies = new Set(stored.filter((code) => Number.isInteger(code) && code >= 1 && code <= 19));
} catch {
  // 저장소가 차단되거나 저장값이 잘못된 경우에도 급식 조회는 계속합니다.
}
const mealsElement = document.querySelector("#meals");
const statusElement = document.querySelector("#status");
const refreshButton = document.querySelector("#refresh");
let activeController = null;
let latestRequest = 0;
let selectedDate = toIsoDate(todayInKorea());
const dateInput = document.querySelector("#meal-date");
const weekButtons = [];
const KEY_STORAGE_NAME = "jungang.neis.apiKey";
const keyInput = document.querySelector("#api-key");
const settingsStatus = document.querySelector("#settings-status");
function readApiKey() {
  try {
    return (localStorage.getItem(KEY_STORAGE_NAME) || "").trim();
  } catch {
    return "";
  }
}

function updateKeyStatus() {
  settingsStatus.textContent = readApiKey()
    ? "인증키가 저장되어 있습니다. 입력칸은 보안을 위해 비워 둡니다."
    : "저장된 인증키가 없습니다. 키 없이 조회합니다.";
}

function saveApiKey(remove = false) {
  try {
    const key = remove ? "" : keyInput.value.trim();
    if (key) localStorage.setItem(KEY_STORAGE_NAME, key);
    else localStorage.removeItem(KEY_STORAGE_NAME);
    keyInput.value = "";
    updateKeyStatus();
    loadMeals();
  } catch {
    keyInput.value = "";
    settingsStatus.textContent = "브라우저 저장소에 접근할 수 없습니다. 브라우저의 사이트 저장 설정을 확인해 주세요.";
  }
}

document.querySelector("#settings-form").addEventListener("submit", (event) => {
  event.preventDefault();
  saveApiKey();
});
document.querySelector("#delete-key").addEventListener("click", () => saveApiKey(true));
updateKeyStatus();

function updateAllergyStatus(saved = true) {
  const count = selectedAllergies.size;
  document.querySelector("#allergy-status").textContent = saved
    ? (count ? `${count}개 선택됨 · 해당 알레르기가 포함된 메뉴를 ⚠ 표시로 강조합니다.` : "선택한 알레르기가 없습니다.")
    : "선택은 현재 화면에 적용했지만 브라우저에 저장하지 못했습니다. 사이트 저장 설정을 확인해 주세요.";
}

for (let code = 1; code < ALLERGENS.length; code++) {
  const label = document.createElement("label");
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.value = String(code);
  checkbox.checked = selectedAllergies.has(code);
  checkbox.setAttribute("aria-describedby", "allergy-help");
  const text = document.createElement("span");
  text.textContent = `${code} ${ALLERGENS[code]}`;
  label.append(checkbox, text);
  checkbox.addEventListener("change", () => {
    if (checkbox.checked) selectedAllergies.add(code);
    else selectedAllergies.delete(code);
    let saved = true;
    try {
      localStorage.setItem(ALLERGY_STORAGE_NAME, JSON.stringify([...selectedAllergies]));
    } catch {
      saved = false;
    }
    updateAllergyStatus(saved);
    renderMeals(lastMealRender.rows, lastMealRender.message, lastMealRender.isSample);
  });
  document.querySelector("#allergy-options").append(label);
}
updateAllergyStatus();

document.querySelector("#school-name").textContent = SCHOOL.name;
document.title = `${SCHOOL.name} | 오늘의 급식`;

// 기기 시간대와 관계없이 한국 날짜로 조회합니다.
function todayInKorea() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date());
  const value = (type) => parts.find((part) => part.type === type).value;
  return `${value("year")}${value("month")}${value("day")}`;
}

function toIsoDate(date) {
  return `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
}

// UTC의 날짜 연산을 사용해 월말·연말·윤년에도 하루씩 정확하게 이동합니다.
function shiftDate(date, days) {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function selectDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < "1900-01-01" || date > "9999-12-31") return;
  const parsed = new Date(`${date}T12:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return;
  selectedDate = date;
  loadMeals();
}

function renderDateControls() {
  dateInput.value = selectedDate;
  document.querySelector("#date-label").textContent = selectedDate === toIsoDate(todayInKorea()) ? "오늘의 식단" : "선택한 날의 식단";
  document.querySelector("#previous-date").disabled = selectedDate === "1900-01-01";
  document.querySelector("#next-date").disabled = selectedDate === "9999-12-31";
  const weekday = new Date(`${selectedDate}T12:00:00Z`).getUTCDay();
  const monday = shiftDate(selectedDate, -((weekday + 6) % 7));
  weekButtons.forEach((button, index) => {
    const date = shiftDate(monday, index);
    button.dataset.date = date;
    button.disabled = date < "1900-01-01" || date > "9999-12-31";
    button.setAttribute("aria-pressed", String(date === selectedDate));
    button.setAttribute("aria-label", `${date} ${["월", "화", "수", "목", "금", "토", "일"][index]}요일 급식`);
    button.lastElementChild.textContent = String(Number(date.slice(8)));
  });
}

for (const [index, day] of ["월", "화", "수", "목", "금", "토", "일"].entries()) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = day;
  if (index >= 5) button.className = "weekend";
  button.append(document.createElement("span"));
  button.addEventListener("click", () => selectDate(button.dataset.date));
  weekButtons.push(button);
  document.querySelector("#week-days").append(button);
}
document.querySelector("#previous-date").addEventListener("click", () => selectDate(shiftDate(selectedDate, -1)));
document.querySelector("#next-date").addEventListener("click", () => selectDate(shiftDate(selectedDate, 1)));
dateInput.addEventListener("change", () => {
  if (dateInput.value && dateInput.validity.valid) selectDate(dateInput.value);
  else dateInput.value = selectedDate;
});
document.querySelector("#go-today").addEventListener("click", () => selectDate(toIsoDate(todayInKorea())));
document.addEventListener("keydown", (event) => {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing) return;
  if (event.target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false']), [role='textbox']")) return;
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  selectDate(shiftDate(selectedDate, event.key === "ArrowLeft" ? -1 : 1));
});

// 메뉴 끝의 알레르기 번호만 분리합니다. 메뉴 중간의 숫자와 설명은 보존합니다.
function parseDish(dish) {
  let name = dish.trim();
  const codes = [];
  const suffix = /(?<![\d.])\s*(\(\s*\d{1,2}(?:\s*\.\s*\d{1,2})*\s*\.?\s*\)|\d{1,2}(?:\.\d{1,2})+\.?|\d{1,2}\.)\s*$/;
  let match;
  while ((match = name.match(suffix))) {
    const numbers = match[1].match(/\d+/g).map(Number);
    if (!numbers.every((code) => ALLERGENS[code])) break;
    codes.unshift(...numbers);
    name = name.slice(0, match.index).trim();
  }
  return { name, codes: [...new Set(codes)] };
}

function renderMeals(rows = [], message = "오늘은 급식이 없어요", isSample = false) {
  lastMealRender = { rows, message, isSample };
  mealsElement.replaceChildren();
  for (const meal of MEALS) {
    const card = document.createElement("article");
    card.className = "meal";
    const heading = document.createElement("div");
    heading.className = "meal-heading";
    const number = document.createElement("span");
    number.className = "meal-number";
    number.textContent = `0${meal.code}`;
    number.setAttribute("aria-hidden", "true");
    const title = document.createElement("h2");
    title.textContent = isSample ? `${meal.name} · 예시 데이터` : meal.name;
    heading.append(number, title);
    card.append(heading);
    const matches = rows.filter((row) => String(row.MMEAL_SC_CODE) === meal.code);
    if (matches.length) {
      const list = document.createElement("ul");
      list.className = "menu";
      for (const row of matches) {
        // br 태그는 메뉴 구분자로만 사용하고, 내용은 텍스트로 출력합니다.
        const dishes = String(row.DDISH_NM || "").split(/<br\s*\/?\s*>|\r?\n/i).map((dish) => dish.trim()).filter(Boolean);
        for (const dish of dishes) {
          const item = document.createElement("li");
          const parsed = parseDish(dish);
          const hasAllergy = parsed.codes.some((code) => selectedAllergies.has(code));
          if (hasAllergy) item.className = "allergy-warning";
          const name = document.createElement("span");
          name.className = "dish-name";
          name.textContent = hasAllergy ? `⚠ ${parsed.name} (내 알레르기 포함)` : parsed.name;
          item.append(name);
          if (parsed.codes.length) {
            const tags = document.createElement("span");
            tags.className = "allergen-tags";
            tags.setAttribute("aria-label", "알레르기 유발 식품");
            for (const code of parsed.codes) {
              const tag = document.createElement("span");
              tag.className = selectedAllergies.has(code) ? "allergen-tag matched-allergen" : "allergen-tag";
              tag.textContent = `${code} ${ALLERGENS[code]}`;
              tags.append(tag);
            }
            item.append(tags);
          }
          list.append(item);
        }
      }
      card.append(list);
      if (!list.children.length) {
        const empty = document.createElement("p");
        empty.className = "empty";
        empty.textContent = "등록된 메뉴가 없습니다.";
        card.append(empty);
      }
    } else {
      const empty = document.createElement("p");
      empty.className = "empty";
      empty.textContent = message;
      card.append(empty);
    }
    const calories = document.createElement("p");
    calories.className = "calories";
    calories.textContent = `칼로리 · ${matches.map((row) => row.CAL_INFO || "정보 없음").join(" / ") || "정보 없음"}`;
    card.append(calories);
    const nutrition = document.createElement("details");
    nutrition.className = "nutrition";
    const summary = document.createElement("summary");
    summary.textContent = "영양 정보 보기";
    nutrition.append(summary);
    const nutrients = matches.flatMap((row) => String(row.NTR_INFO || "").split(/<br\s*\/?\s*>|\r?\n/i).map((line) => line.trim()).filter(Boolean));
    if (nutrients.length) {
      const list = document.createElement("ul");
      for (const nutrient of nutrients) {
        const item = document.createElement("li");
        item.textContent = nutrient;
        list.append(item);
      }
      nutrition.append(list);
    } else {
      const empty = document.createElement("p");
      empty.textContent = "등록된 영양 정보가 없습니다.";
      nutrition.append(empty);
    }
    card.append(nutrition);
    mealsElement.append(card);
  }
}

async function loadMeals() {
  activeController?.abort();
  const requestId = ++latestRequest;
  const controller = new AbortController();
  activeController = controller;
  refreshButton.disabled = true;
  mealsElement.setAttribute("aria-busy", "true");
  statusElement.classList.remove("error");
  statusElement.textContent = "급식 정보를 불러오는 중입니다.";
  const isoDate = selectedDate;
  const date = isoDate.replaceAll("-", "");
  const noMealsMessage = isoDate === toIsoDate(todayInKorea()) ? "오늘은 급식이 없어요" : "선택한 날은 급식이 없어요";
  renderDateControls();
  const time = document.querySelector("#today");
  time.dateTime = isoDate;
  time.textContent = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", weekday: "long"
  }).format(new Date(`${isoDate}T12:00:00+09:00`));
  renderMeals([], "급식 정보를 불러오는 중입니다.");
  const params = new URLSearchParams({
    Type: "json", pIndex: "1", pSize: "100",
    ATPT_OFCDC_SC_CODE: SCHOOL.officeCode,
    SD_SCHUL_CODE: SCHOOL.schoolCode, MLSV_YMD: date
  });
  const apiKey = readApiKey();
  if (apiKey) params.set("KEY", apiKey);
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`${API_URL}?${params}`, { signal: controller.signal, cache: "no-store" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (requestId !== latestRequest) return;
    const blocks = data.mealServiceDietInfo;
    const result = data.RESULT || blocks?.flatMap((block) => block.head || []).find((head) => head.RESULT)?.RESULT;
    if (result?.CODE === "INFO-200") {
      renderMeals([], noMealsMessage);
      statusElement.textContent = noMealsMessage;
      return;
    }
    if (result && result.CODE !== "INFO-000") throw new Error(`${result.CODE}: ${result.MESSAGE}`);
    if (!Array.isArray(blocks)) throw new Error("예상하지 못한 API 응답입니다.");
    const rows = blocks.flatMap((block) => block.row || []).filter((row) => row.MLSV_YMD === date);
    if (!rows.length) {
      renderMeals([], noMealsMessage);
      statusElement.textContent = noMealsMessage;
      return;
    }
    renderMeals(rows, noMealsMessage);
    const updated = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit" }).format(new Date());
    statusElement.textContent = `마지막 확인 ${updated} · 학교에서 등록한 식단을 표시합니다.`;
  } catch {
    if (requestId !== latestRequest) return;
    renderMeals(SAMPLE_MEALS, "", true);
    statusElement.classList.add("error");
    statusElement.textContent = "예시 데이터 · 인터넷 연결 또는 API 응답을 확인할 수 없어 가상의 하루 식단을 표시합니다. 선택한 날짜의 실제 급식이 아닙니다.";
  } finally {
    clearTimeout(timeout);
    if (requestId === latestRequest) {
      activeController = null;
      refreshButton.disabled = false;
      mealsElement.setAttribute("aria-busy", "false");
    }
  }
}

refreshButton.addEventListener("click", loadMeals);
document.addEventListener("visibilitychange", () => { if (!document.hidden) loadMeals(); });
renderMeals([], "급식 정보를 불러오는 중입니다.");
loadMeals();
setInterval(() => { if (!document.hidden) loadMeals(); }, 5 * 60 * 1000);
