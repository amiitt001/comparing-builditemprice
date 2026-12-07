import { useAppData } from '../context/AppDataContext';
import { PinIcon, ChevronDown } from './Icons';

export default function CitySelect({ id = 'city', value, onChange, includeAll = true, className = '', label }) {
  const { cities, city, setCity, loading } = useAppData();
  const controlled = value !== undefined;
  const selected = controlled ? value : city;

  const handle = (e) => {
    const next = e.target.value;
    if (!controlled) setCity(next);
    onChange?.(next);
  };

  return (
    <label className={`city-select ${className}`}>
      <span className="sr-only">{label || 'Filter by city'}</span>
      <PinIcon size={15} />
      <select id={id} value={selected || ''} onChange={handle} disabled={loading && !cities.length}>
        {includeAll && <option value="">All cities</option>}
        {!includeAll && !selected && <option value="">Select a city</option>}
        {cities.map((c) => (
          <option key={c.city} value={c.city}>
            {c.city}
          </option>
        ))}
      </select>
      <ChevronDown size={14} className="city-select__chevron" />
    </label>
  );
}
