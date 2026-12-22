// Car makes and their models, offered in the auto loan's vehicle step (two dropdowns: make, then
// its model). The client shows this list and the API accepts only what is in it — add a make or a
// model here, and both follow (shown in alphabetical order whatever the order here).

const LIST: Record<string, readonly string[]> = {
  Audi: ['A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'Q2', 'Q3', 'Q5', 'Q7', 'Q8', 'e-tron'],
  BMW: ['1 Series', '2 Series', '3 Series', '4 Series', '5 Series', '7 Series', 'X1', 'X3', 'X5', 'X6', 'X7', 'i4', 'iX'],
  BYD: ['Atto 3', 'Dolphin', 'Han', 'Seal', 'Song Plus', 'Tang'],
  Chevrolet: ['Camaro', 'Captiva', 'Cruze', 'Equinox', 'Malibu', 'Spark', 'Tahoe', 'Trax'],
  Ford: ['Edge', 'Escape', 'Explorer', 'F-150', 'Fiesta', 'Focus', 'Fusion', 'Mustang', 'Ranger', 'Transit'],
  Honda: ['Accord', 'CR-V', 'Civic', 'Fit', 'HR-V', 'Insight', 'Odyssey', 'Pilot'],
  Hyundai: ['Elantra', 'Ioniq', 'Ioniq 5', 'Kona', 'Santa Fe', 'Sonata', 'Tucson', 'i30'],
  Jeep: ['Cherokee', 'Compass', 'Grand Cherokee', 'Renegade', 'Wrangler'],
  Kia: ['Ceed', 'EV6', 'Niro', 'Optima', 'Rio', 'Sorento', 'Soul', 'Sportage', 'K5'],
  Lexus: ['ES', 'GX', 'IS', 'LX', 'NX', 'RX', 'UX'],
  Mazda: ['CX-3', 'CX-30', 'CX-5', 'CX-9', 'Mazda2', 'Mazda3', 'Mazda6', 'MX-5'],
  'Mercedes-Benz': ['A-Class', 'C-Class', 'CLA', 'E-Class', 'G-Class', 'GLA', 'GLC', 'GLE', 'GLS', 'S-Class', 'Sprinter', 'Vito'],
  Mitsubishi: ['ASX', 'Eclipse Cross', 'L200', 'Lancer', 'Outlander', 'Pajero'],
  Nissan: ['Juke', 'Leaf', 'Murano', 'Navara', 'Patrol', 'Qashqai', 'Rogue', 'Sentra', 'X-Trail'],
  Opel: ['Astra', 'Corsa', 'Crossland', 'Grandland', 'Insignia', 'Mokka', 'Zafira'],
  Porsche: ['911', 'Cayenne', 'Macan', 'Panamera', 'Taycan'],
  Subaru: ['Crosstrek', 'Forester', 'Impreza', 'Legacy', 'Outback', 'XV'],
  Tesla: ['Model 3', 'Model S', 'Model X', 'Model Y'],
  Toyota: ['Auris', 'Camry', 'C-HR', 'Corolla', 'Highlander', 'Hilux', 'Land Cruiser', 'Land Cruiser Prado', 'Prius', 'RAV4', 'Yaris'],
  Volkswagen: ['Golf', 'ID.4', 'Jetta', 'Passat', 'Polo', 'T-Roc', 'Tiguan', 'Touareg', 'Transporter'],
};

const abc = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true });

/** Each make's models, in alphabetical order. */
export const VEHICLE_MODELS: Record<string, readonly string[]> = Object.fromEntries(Object.entries(LIST).map(([make, models]) => [make, [...models].sort(abc)]));

/** The makes, in alphabetical order. */
export const VEHICLE_MAKES = Object.keys(LIST).sort(abc);

/** Whether the model is one of the make's. */
export const isVehicleModel = (make: string, model: string): boolean => !!VEHICLE_MODELS[make]?.includes(model);
