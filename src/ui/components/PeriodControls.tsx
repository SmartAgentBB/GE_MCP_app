import {
  buildEraPresets,
  DEFAULT_DATA_RANGE,
  type DataYearRange,
  type EraPresetId,
} from "../../types";

interface EraQuickBarProps {
  startYear: number;
  endYear: number;
  dataRange?: DataYearRange;
  disabled?: boolean;
  onSelectRange: (startYear: number, endYear: number) => void;
}

export function EraQuickBar({
  startYear,
  endYear,
  dataRange = DEFAULT_DATA_RANGE,
  disabled,
  onSelectRange,
}: EraQuickBarProps) {
  const presets = buildEraPresets(dataRange.minYear, dataRange.maxYear);
  return (
    <div className="btn-group" role="group" aria-label="시대 빠른 선택">
      {presets.map((preset) => {
        const active = startYear === preset.startYear && endYear === preset.endYear;
        return (
          <button
            key={preset.id}
            type="button"
            disabled={disabled}
            title={preset.label}
            className={`seg-btn ${active ? "active" : ""}`}
            onClick={() => onSelectRange(preset.startYear, preset.endYear)}
          >
            {preset.shortLabel}
          </button>
        );
      })}
    </div>
  );
}

interface YearRangePickerProps {
  startYear: number;
  endYear: number;
  dataRange?: DataYearRange;
  disabled?: boolean;
  onChangeRange: (startYear: number, endYear: number) => void;
}

export function YearRangePicker({
  startYear,
  endYear,
  dataRange = DEFAULT_DATA_RANGE,
  disabled,
  onChangeRange,
}: YearRangePickerProps) {
  const years = dataRange.years;
  const yearsDesc = [...years].reverse();

  return (
    <div className="range-picker" aria-label="연도 구간 선택">
      <select
        className="select-input"
        aria-label="시작 연도"
        disabled={disabled}
        value={startYear}
        onChange={(e) => {
          const nextStart = Number(e.target.value);
          onChangeRange(Math.min(nextStart, endYear), Math.max(nextStart, endYear));
        }}
      >
        {years.map((y) => (
          <option key={y} value={y}>
            {y}년
          </option>
        ))}
      </select>
      <span className="range-sep">~</span>
      <select
        className="select-input"
        aria-label="종료 연도"
        disabled={disabled}
        value={endYear}
        onChange={(e) => {
          const nextEnd = Number(e.target.value);
          onChangeRange(Math.min(startYear, nextEnd), Math.max(startYear, nextEnd));
        }}
      >
        {yearsDesc.map((y) => (
          <option key={y} value={y}>
            {y}년
          </option>
        ))}
      </select>
    </div>
  );
}

interface SingleScopePickerProps {
  scope: string;
  dataRange?: DataYearRange;
  disabled?: boolean;
  onChangeScope: (nextScope: string) => void;
}

const SCOPE_ERA_IDS: EraPresetId[] = ["ALL", "GOLDEN", "PANDEMIC", "ENDEMIC"];

export function SingleScopePicker({
  scope,
  dataRange = DEFAULT_DATA_RANGE,
  disabled,
  onChangeScope,
}: SingleScopePickerProps) {
  const years = dataRange.years;
  const numericYear = Number(scope);
  const isSingleYear = Number.isInteger(numericYear) && years.includes(numericYear);
  const yearsDesc = [...years].reverse();
  const scopeEras = buildEraPresets(dataRange.minYear, dataRange.maxYear)
    .filter((preset) => SCOPE_ERA_IDS.includes(preset.id))
    .map((preset) => ({
      id: preset.id,
      label: preset.id === "ALL" ? "역대 전체" : preset.shortLabel,
    }));

  return (
    <div className="scope-picker-wrap">
      <div className="btn-group" role="group" aria-label="시대 범위 선택">
        {scopeEras.map((era) => (
          <button
            key={era.id}
            type="button"
            disabled={disabled}
            className={`seg-btn ${scope === era.id ? "active" : ""}`}
            onClick={() => onChangeScope(era.id)}
          >
            {era.label}
          </button>
        ))}
      </div>

      <div className="year-stepper">
        <button
          type="button"
          className="step-btn"
          disabled={disabled || (isSingleYear && numericYear <= years[0])}
          title="이전 연도"
          onClick={() => {
            const target = isSingleYear ? numericYear - 1 : years[years.length - 1];
            onChangeScope(String(target));
          }}
        >
          ◀
        </button>
        <select
          className="select-input"
          aria-label="단일 연도 선택"
          disabled={disabled}
          value={isSingleYear ? String(numericYear) : ""}
          onChange={(e) => {
            if (e.target.value) onChangeScope(e.target.value);
          }}
        >
          {!isSingleYear && (
            <option value="" disabled>
              연도별 보기
            </option>
          )}
          {yearsDesc.map((y) => (
            <option key={y} value={String(y)}>
              {y}년
            </option>
          ))}
        </select>
        <button
          type="button"
          className="step-btn"
          disabled={disabled || (isSingleYear && numericYear >= years[years.length - 1])}
          title="다음 연도"
          onClick={() => {
            const target = isSingleYear ? numericYear + 1 : years[years.length - 1];
            onChangeScope(String(target));
          }}
        >
          ▶
        </button>
      </div>
    </div>
  );
}
