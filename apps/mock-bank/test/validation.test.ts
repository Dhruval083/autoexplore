import { describe, expect, it } from 'vitest';
import { amountError, DAILY_TRANSFER_LIMIT, fileError, incomeError, patterns, UPLOAD_MAX_BYTES } from '../src/data/validation';

describe('amountError', () => {
  it('accepts dollars with up to two decimals, up to the limit', () => {
    expect(amountError('1')).toBeNull();
    expect(amountError('25.5')).toBeNull();
    expect(amountError('25.50')).toBeNull();
    expect(amountError(String(DAILY_TRANSFER_LIMIT))).toBeNull();
  });

  it('reports each kind of bad amount with its own message', () => {
    expect(amountError('')).toBe('err.required');
    expect(amountError('  ')).toBe('err.required');
    expect(amountError('-5')).toBe('err.amountFormat');
    expect(amountError('1,000')).toBe('err.amountFormat');
    expect(amountError('0.00')).toBe('err.amountPositive');
    expect(amountError('5000.01')).toBe('err.amountLimit');
    expect(amountError('100', 50)).toBe('err.amountLimit');
  });
});

describe('incomeError', () => {
  it('uses the minimum of the chosen card', () => {
    expect(incomeError('30000', 'CLASSIC')).toBeNull();
    expect(incomeError('49999', 'GOLD')).toBe('err.incomeTooLow');
    expect(incomeError('50000', 'GOLD')).toBeNull();
    expect(incomeError('119999', 'PLATINUM')).toBe('err.incomeTooLow');
    expect(incomeError('', 'GOLD')).toBe('err.required');
    expect(incomeError('50000.5', 'GOLD')).toBe('err.wholeNumber');
  });
});

describe('fileError', () => {
  it('accepts PDF, PNG and JPG files up to 2 MB', () => {
    expect(fileError('payslip.pdf', 1000)).toBeNull();
    expect(fileError('PHOTO.JPG', UPLOAD_MAX_BYTES)).toBeNull();
  });

  it('rejects other types and files that are too large', () => {
    expect(fileError('notes.txt', 10)).toBe('err.fileType');
    expect(fileError('no-extension', 10)).toBe('err.fileType');
    expect(fileError('scan.png', UPLOAD_MAX_BYTES + 1)).toBe('err.fileSize');
  });
});

describe('patterns', () => {
  it('match the examples shown in the error messages', () => {
    expect(patterns.mobile.test('+6581234567')).toBe(true);
    expect(patterns.nric.test('S1234567A')).toBe(true);
    expect(patterns.uen.test('201912345K')).toBe(true);
    expect(patterns.swift.test('DEMOSGSG')).toBe(true);
    expect(patterns.swift.test('DEMOSGSGXXX')).toBe(true);
    expect(patterns.swift.test('DEMOSGSGX')).toBe(false);
  });
});
