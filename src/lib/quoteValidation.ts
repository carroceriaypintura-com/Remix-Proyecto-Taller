import type { Language } from '../types';

// Shared by the details step and the final send guard.
export function validateQuoteContact(vehicle: string, phone: string, lang: Language): { vehicle?: string; phone?: string } {
  const errors: { vehicle?: string; phone?: string } = {};
  if (!vehicle.trim()) {
    errors.vehicle = lang === 'es' ? 'Escribe tu vehículo (marca, modelo y año).' : 'Enter your vehicle (make, model and year).';
  } else if (vehicle.trim().length > 50) {
    errors.vehicle = lang === 'es' ? 'El vehículo debe tener 50 caracteres o menos.' : 'Vehicle must be 50 characters or fewer.';
  }
  if (phone.replace(/\D/g, '').length < 10) {
    errors.phone = lang === 'es' ? 'Escribe un teléfono válido de al menos 10 dígitos.' : 'Enter a valid phone number with at least 10 digits.';
  }
  return errors;
}
