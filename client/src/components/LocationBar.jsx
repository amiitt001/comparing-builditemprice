import { useState } from 'react';
import { useLocation, RADIUS_OPTIONS } from '../context/LocationContext';
import CitySelect from './CitySelect';
import { Spinner } from './ui';
import { CheckIcon, InfoIcon, LocateIcon, PinIcon } from './Icons';

/**
 * Location control: detect with the browser, choose a radius, or fall back to a
 * manual city / PIN search. Permission is only requested when the user presses
 * "Detect my location" — nothing happens on mount and no tracking is started.
 */
export default function LocationBar({
  heading = 'Find suppliers near you',
  hint = 'Detect your location to sort the closest yards and show distances.',
  showRadius = true,
  showManual = true,
  onPincode,
  onLocated,
}) {
  const { coords, status, error, source, radiusKm, setRadiusKm, detect, useCity, clear, active } = useLocation();
  const [manualCity, setManualCity] = useState('');
  const [pin, setPin] = useState('');

  const locating = status === 'locating';

  const handleDetect = () => {
    detect();
    onLocated?.();
  };

  const handleManual = (e) => {
    e.preventDefault();
    const code = pin.trim();
    // A full PIN is more specific than a city selection, so let it win when both
    // fields are filled rather than silently ignoring what the user typed.
    if (code.length === 6 && onPincode) {
      onPincode(code);
      setPin('');
      return;
    }
    if (manualCity) {
      if (useCity(manualCity)) {
        setManualCity('');
        onLocated?.();
      }
    }
  };

  return (
    <section className="location-bar" aria-label="Location and search radius">
      <div className="location-bar__head">
        <span className="location-bar__glyph" aria-hidden="true">
          <PinIcon size={18} />
        </span>
        <div className="location-bar__copy">
          <strong>{heading}</strong>
          <p>{hint}</p>
        </div>
        <div className="location-bar__cta">
          <button type="button" className="btn btn--primary btn--sm" onClick={handleDetect} disabled={locating}>
            {locating ? (
              <>
                <Spinner label="Detecting location" /> Detecting…
              </>
            ) : (
              <>
                <LocateIcon size={15} /> {active ? 'Update location' : 'Detect my location'}
              </>
            )}
          </button>
          {active && (
            <button type="button" className="btn btn--ghost btn--sm" onClick={clear}>
              Clear
            </button>
          )}
        </div>
      </div>

      {status === 'success' && coords && (
        <p className="location-bar__status is-success">
          <CheckIcon size={14} />
          <span>
            Location set: <strong>{coords.lat.toFixed(4)}, {coords.lng.toFixed(4)}</strong>
            {coords.accuracy != null ? ` · accurate to ±${coords.accuracy} m` : ''}
            {source === 'city' ? ' · city centre' : ''}
          </span>
        </p>
      )}

      {error && (
        <p className="location-bar__status is-error" role="alert">
          <InfoIcon size={14} />
          <span>{error}</span>
          <button type="button" className="text-link" onClick={handleDetect}>
            Retry
          </button>
        </p>
      )}

      {showRadius && (
        <div className="location-bar__row">
          <span className="location-bar__label">Search radius</span>
          <div className="chip-row chip-row--tight" role="group" aria-label="Search radius">
            {RADIUS_OPTIONS.map((km) => (
              <button
                key={km}
                type="button"
                className={`chip${radiusKm === km ? ' is-active' : ''}`}
                aria-pressed={radiusKm === km}
                onClick={() => setRadiusKm(km)}
              >
                {km} km
              </button>
            ))}
          </div>
        </div>
      )}

      {showManual && (
        <form className="location-bar__row location-bar__manual" onSubmit={handleManual}>
          <span className="location-bar__label">Or search manually</span>
          <CitySelect
            value={manualCity}
            onChange={setManualCity}
            includeAll={false}
            label="Choose a city"
            className="city-select--inline"
          />
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="PIN code"
            aria-label="PIN code"
            className="location-bar__pin"
          />
          <button type="submit" className="btn btn--secondary btn--sm" disabled={!manualCity && pin.length < 6}>
            Search
          </button>
        </form>
      )}
    </section>
  );
}
