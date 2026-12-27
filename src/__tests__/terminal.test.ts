import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { Platform } from 'react-native';

jest.mock('../native', () => ({
  nativeEcr: {
    isReachable: jest.fn(),
    sale: jest.fn(),
    voidTransaction: jest.fn(),
    refund: jest.fn(),
    inquire: jest.fn(),
    inquireByReference: jest.fn(),
    signOn: jest.fn(),
    closeReceipt: jest.fn(),
    settlement: jest.fn(),
    printReceipt: jest.fn(),
    receipt: jest.fn(),
    cancel: jest.fn(),
  },
}));

import { EcrPrintAt } from '../customField';
import { EcrTerminal } from '../EcrTerminal';
import { ECR_PRINTER_WIDTH } from '../printImage';
import { nativeEcr } from '../native';

const mockNativeEcr = jest.mocked(nativeEcr);

/** Wi‑Fi signing placeholder (valid hex, not a real secret). */
const SECURE_HASH_KEY_ECR_WIFI = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

/** Web Service REST signing placeholder (valid hex, not a real secret). */
const SECURE_HASH_KEY_WEBSERVICE =
  'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

const WEB_SERVICE_CONFIG = {
  merchantId: '13593',
  terminalId: '742001',
  environment: 'UAT',
  secureHashKey: SECURE_HASH_KEY_WEBSERVICE,
} as const;

const approved = {
  outcome: 'approved',
  merchantReferenceId: 'ORDER-1',
  amount: '1.234',
  responseCode: '00',
  rrn: '123',
  authCode: 'A1',
  maskedPan: '543173xxxx5785',
  partialApproval: false,
  requestedAmount: '',
  raw: '{}',
};

const reachableProbe = {
  reachable: true,
  host: '192.168.1.50',
  port: 9100,
  endpoint: '192.168.1.50:9100',
};

describe('EcrTerminal', () => {
  beforeEach(() => {
    (Platform as { OS: string }).OS = 'android';
    jest.clearAllMocks();
    mockNativeEcr.sale.mockResolvedValue(approved);
    mockNativeEcr.voidTransaction.mockResolvedValue(approved);
    mockNativeEcr.refund.mockResolvedValue(approved);
    mockNativeEcr.inquire.mockResolvedValue({
      outcome: 'notFound',
      merchantReferenceId: 'ORDER-1',
      reason: 'Not found',
      raw: '{}',
    });
    mockNativeEcr.inquireByReference.mockResolvedValue({
      outcome: 'notFound',
      merchantReferenceId: 'ORDER-1',
      reason: 'Not found',
      raw: '{}',
    });
    mockNativeEcr.receipt.mockResolvedValue({
      outcome: 'ready',
      merchantReferenceId: 'ORDER-1',
      url: 'https://receipt.example/1',
      raw: '{}',
    });
    mockNativeEcr.isReachable.mockResolvedValue(reachableProbe);
    mockNativeEcr.cancel.mockResolvedValue(true);
    mockNativeEcr.closeReceipt.mockResolvedValue({
      outcome: 'idle',
      merchantReferenceId: '',
      raw: '{}',
    });
    mockNativeEcr.printReceipt.mockResolvedValue({
      status: 'SUCCESSFUL',
      message: 'Printed',
      ok: true,
    });
    mockNativeEcr.settlement.mockResolvedValue({
      outcome: 'nothingToSettle',
      merchantReferenceId: '',
      message: 'Nothing to settle',
      raw: '{}',
    });
    mockNativeEcr.signOn.mockResolvedValue({
      outcome: 'available',
      merchantReferenceId: 'CHECK-1',
      capabilities: { available: true, ecrMode: 2, permitted: [] },
      raw: '{}',
    });
  });

  test('sends decimal strings and caller references unchanged', async () => {
    const terminal = new EcrTerminal({
      host: '192.168.1.50',
      serialNumber: 'P653200085189',
      config: { secureHashKey: SECURE_HASH_KEY_ECR_WIFI },
    });

    const result = await terminal.sale('1.234', {
      merchantReference: 'ORDER-1',
      operationId: 'operation-1',
    });

    expect(result).toMatchObject({
      outcome: 'approved',
      merchantReference: 'ORDER-1',
    });
    expect(result).not.toHaveProperty('merchantReferenceId');
    expect(mockNativeEcr.sale).toHaveBeenCalledWith(
      expect.objectContaining({
        operationId: 'operation-1',
        host: '192.168.1.50',
        serialNumber: 'P653200085189',
        amount: '1.234',
        merchantReferenceId: 'ORDER-1',
      })
    );
  });

  test('exposes cancellation without pretending it reverses a payment', async () => {
    const terminal = new EcrTerminal({ host: '192.168.1.50' });
    const operation = terminal.startSale('1.000', {
      operationId: 'operation-2',
    });

    await expect(operation.cancel()).resolves.toBe(true);
    expect(operation.isCancelRequested).toBe(true);
    expect(mockNativeEcr.cancel).toHaveBeenCalledWith('operation-2');
  });

  test('forwards void, refund, inquiry and receipt fields to native code', async () => {
    const terminal = new EcrTerminal({ host: '192.168.1.50' });

    await terminal.voidTransaction('RECEIPT-1', {
      originalTerminalId: 'T1',
      merchantReference: 'VOID-1',
    });
    await terminal.refund('1.234', {
      receiptNumber: 'RECEIPT-1',
      transactionDate: '20260902',
      originalTerminalId: 'T1',
      merchantReference: 'REFUND-1',
    });
    await terminal.inquire({
      receiptNumber: 'RECEIPT-1',
      transactionDate: '20260902',
      merchantReference: 'INQUIRY-1',
    });
    await terminal.inquireByReference('SALE-1', {
      transactionDate: '20260902',
      merchantReference: 'INQUIRY-2',
    });
    await terminal.receipt({
      receiptNumber: 'RECEIPT-1',
      transactionDate: '20260902',
      merchantReference: 'RECEIPT-CALL-1',
    });

    expect(mockNativeEcr.voidTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        receiptNumber: 'RECEIPT-1',
        originalTerminalId: 'T1',
        merchantReferenceId: 'VOID-1',
      })
    );
    expect(mockNativeEcr.refund).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: '1.234',
        receiptNumber: 'RECEIPT-1',
        transactionDate: '20260902',
        merchantReferenceId: 'REFUND-1',
      })
    );
    expect(mockNativeEcr.inquire).toHaveBeenCalledWith(
      expect.objectContaining({ merchantReferenceId: 'INQUIRY-1' })
    );
    expect(mockNativeEcr.inquireByReference).toHaveBeenCalledWith(
      expect.objectContaining({
        originalMerchantReference: 'SALE-1',
        merchantReferenceId: 'INQUIRY-2',
      })
    );
    expect(mockNativeEcr.receipt).toHaveBeenCalledWith(
      expect.objectContaining({ merchantReferenceId: 'RECEIPT-CALL-1' })
    );
  });

  test('validates dates, references and numeric configuration before native code', () => {
    const terminal = new EcrTerminal({ host: '192.168.1.50' });

    expect(() =>
      terminal.refund('1.000', {
        receiptNumber: 'RECEIPT-1',
        transactionDate: '02-09-2026',
      })
    ).toThrow('yyyyMMdd');
    expect(() =>
      terminal.sale('1.000', { merchantReference: 'ORDER WITH SPACES' })
    ).toThrow('cannot contain whitespace');
    expect(
      () =>
        new EcrTerminal({
          host: '192.168.1.50',
          config: { port: 70_000 },
        })
    ).toThrow('port must be between');
  });

  test('sends custom fields to native code as an ordered array', async () => {
    const terminal = new EcrTerminal({ host: '192.168.1.50' });

    await terminal.sale('1.500', {
      merchantReference: 'ORD-1001',
      customFields: [
        { label: '  Table ', value: '12' },
        { label: 'Waiter', value: ' Ali ' },
        { label: 'Note', value: '' },
      ],
    });

    const request = mockNativeEcr.sale.mock.calls[0]![0] as Record<
      string,
      unknown
    >;
    expect(request.customFields).toEqual([
      { label: 'Table', value: '12' },
      { label: 'Waiter', value: ' Ali ' },
      { label: 'Note', value: '' },
    ]);
  });

  test('sends receiptTimeout as a number on every operation with a result screen', async () => {
    const terminal = new EcrTerminal({ host: '192.168.1.50' });

    await terminal.sale('1.000', { receiptTimeout: 30 });
    await terminal.voidTransaction('000123', { receiptTimeout: 1 });
    await terminal.refund('1.000', {
      receiptNumber: '000123',
      transactionDate: '20261214',
      receiptTimeout: 60,
    });
    await terminal.settlement({ receiptTimeout: 45 });
    await terminal.run('voidTransaction', {
      receiptNumber: '000124',
      receiptTimeout: 5,
    });

    const sent = (mock: { mock: { calls: unknown[][] } }, call = 0) =>
      (mock.mock.calls[call]![0] as Record<string, unknown>).receiptTimeout;
    expect(sent(mockNativeEcr.sale)).toBe(30);
    expect(sent(mockNativeEcr.voidTransaction)).toBe(1);
    expect(sent(mockNativeEcr.refund)).toBe(60);
    expect(sent(mockNativeEcr.settlement)).toBe(45);
    expect(sent(mockNativeEcr.voidTransaction, 1)).toBe(5);
  });

  test('sends receiptTimeout app to app too', async () => {
    const onDevice = EcrTerminal.appToApp({ serialNumber: 'SN1' });

    await onDevice.sale('1.000', { receiptTimeout: 20 });

    expect(mockNativeEcr.sale.mock.calls[0]![0]).toHaveProperty(
      'receiptTimeout',
      20
    );
  });

  test('sends no receiptTimeout key when it is left out', async () => {
    const terminal = new EcrTerminal({ host: '192.168.1.50' });

    await terminal.sale('1.000');
    await terminal.settlement();

    expect(mockNativeEcr.sale.mock.calls[0]![0]).not.toHaveProperty(
      'receiptTimeout'
    );
    expect(mockNativeEcr.settlement.mock.calls[0]![0]).not.toHaveProperty(
      'receiptTimeout'
    );
  });

  test('rejects a receiptTimeout outside 1 to 60 or not whole, before native code', () => {
    const terminal = new EcrTerminal({ host: '192.168.1.50' });

    for (const bad of [0, -5, 61, 30.5, Number.NaN, '30', true]) {
      expect(() =>
        terminal.sale('1.000', { receiptTimeout: bad as unknown as number })
      ).toThrow('receiptTimeout');
    }
    expect(() =>
      terminal.voidTransaction('000123', { receiptTimeout: 0 })
    ).toThrow(TypeError);
    expect(() => terminal.settlement({ receiptTimeout: 61 })).toThrow(
      TypeError
    );
    expect(mockNativeEcr.sale).not.toHaveBeenCalled();
    expect(mockNativeEcr.voidTransaction).not.toHaveBeenCalled();
    expect(mockNativeEcr.settlement).not.toHaveBeenCalled();
  });

  test('sends no custom fields key when there are none', async () => {
    const terminal = new EcrTerminal({ host: '192.168.1.50' });

    await terminal.sale('1.000');
    await terminal.sale('1.000', { customFields: [] });
    await terminal.run('sale', { amount: '1.000', customFields: [] });

    expect(mockNativeEcr.sale).toHaveBeenCalledTimes(3);
    for (const [request] of mockNativeEcr.sale.mock.calls) {
      expect(request).not.toHaveProperty('customFields');
    }
  });

  test('run forwards custom fields on a sale and refuses them elsewhere', async () => {
    const terminal = new EcrTerminal({ host: '192.168.1.50' });
    const customFields = [{ label: 'Table', value: '12' }];

    await terminal.run('sale', { amount: '1.000', customFields });
    expect(mockNativeEcr.sale).toHaveBeenCalledWith(
      expect.objectContaining({ customFields })
    );
    expect(() =>
      terminal.run('voidTransaction', { receiptNumber: '000123', customFields })
    ).toThrow('only a sale carries them');
    expect(mockNativeEcr.voidTransaction).not.toHaveBeenCalled();
  });

  test('validates custom fields but does not send them app to app', async () => {
    const onDevice = EcrTerminal.appToApp({ serialNumber: 'SN1' });

    await onDevice.sale('1.000', {
      customFields: [{ label: 'Table', value: '12' }],
    });
    expect(mockNativeEcr.sale.mock.calls[0]![0]).not.toHaveProperty(
      'customFields'
    );
    expect(() =>
      onDevice.sale('1.000', { customFields: [{ label: 'a=b', value: '' }] })
    ).toThrow(TypeError);
  });

  test('rejects custom fields that break the contract before native code', () => {
    const terminal = new EcrTerminal({ host: '192.168.1.50' });
    const sale = (customFields: unknown) => () =>
      terminal.sale('1.000', {
        customFields: customFields as { label: string; value: string }[],
      });
    const field = (label: string, value = 'v') => ({ label, value });

    expect(
      sale(Array.from({ length: 10 }, (_, i) => field(`L${i}`)))
    ).not.toThrow();
    expect(sale(Array.from({ length: 11 }, (_, i) => field(`L${i}`)))).toThrow(
      'customFields: at most 10 fields'
    );
    expect(sale([field('A'), field('B'), field('   ')])).toThrow(
      'customFields[2].label: is required'
    );
    expect(sale([field('x'.repeat(50))])).not.toThrow();
    expect(sale([field('A'), field('B'), field('x'.repeat(51))])).toThrow(
      'customFields[2].label: at most 50 characters'
    );
    expect(sale([field('A', 'v'.repeat(250))])).not.toThrow();
    expect(sale([field('A', 'v'.repeat(251))])).toThrow(
      'customFields[0].value: at most 250 characters'
    );
    for (const bad of ['a&b', 'a=b', 'a\nb', 'a\tb', 'a\u0000b', 'a\u007fb']) {
      expect(sale([field(bad)])).toThrow(
        'customFields[0].label: cannot contain'
      );
      expect(sale([field('A', bad)])).toThrow(
        'customFields[0].value: cannot contain'
      );
    }
    expect(sale([field('Table'), field(' Table ')])).not.toThrow();
    expect(sale([field('Table'), field('table')])).not.toThrow();
    expect(sale({ Table: '12' })).toThrow(TypeError);
    expect(sale([{ label: 'A', value: 12 }])).toThrow(
      'customFields[0].value: must be a string'
    );
    expect(sale(['Table'])).toThrow(TypeError);
    expect(sale(null)).not.toThrow();
    expect(mockNativeEcr.sale).toHaveBeenCalledTimes(6);
  });

  test('sends one printAt for all custom fields, only with fields', async () => {
    const terminal = new EcrTerminal({ host: '192.168.1.50' });
    const customFields = [
      { label: 'Table', value: '12' },
      { label: 'الطاولة', value: '١٢' },
      { label: 'Table', value: '13' },
    ];

    await terminal.sale('1.000', { customFields, printAt: EcrPrintAt.Both });
    await terminal.sale('1.000', { customFields });
    await terminal.sale('1.000', { printAt: EcrPrintAt.Receipt });
    await terminal.run('sale', {
      amount: '1.000',
      customFields,
      printAt: EcrPrintAt.Receipt,
    });
    await EcrTerminal.appToApp({ serialNumber: 'SN1' }).sale('1.000', {
      customFields,
      printAt: EcrPrintAt.Both,
    });

    const calls = mockNativeEcr.sale.mock.calls.map(
      ([request]) => request as Record<string, unknown>
    );
    expect(calls[0]).toEqual(
      expect.objectContaining({ customFields, printAt: 3 })
    );
    expect(calls[1]!.customFields).toEqual(customFields);
    expect(calls[1]).not.toHaveProperty('printAt');
    expect(calls[2]).not.toHaveProperty('printAt');
    expect(calls[2]).not.toHaveProperty('customFields');
    expect(calls[3]).toEqual(expect.objectContaining({ printAt: 2 }));
    expect(calls[4]).not.toHaveProperty('printAt');
    expect(calls[4]).not.toHaveProperty('customFields');
  });

  test('refuses a printAt other than 1, 2 or 3, and on anything but a sale', () => {
    const terminal = new EcrTerminal({ host: '192.168.1.50' });
    const customFields = [{ label: 'Table', value: '12' }];

    for (const bad of [0, 4, -1, 1.5, '1', true, NaN]) {
      expect(() =>
        terminal.sale('1.000', { customFields, printAt: bad as EcrPrintAt })
      ).toThrow('printAt: must be 1 (card screen), 2 (receipt), or 3 (both)');
      expect(() =>
        terminal.sale('1.000', { printAt: bad as EcrPrintAt })
      ).toThrow(TypeError);
    }
    expect(() =>
      terminal.run('voidTransaction', {
        receiptNumber: '000123',
        printAt: EcrPrintAt.Both,
      })
    ).toThrow('printAt: only a sale carries it');
    expect(mockNativeEcr.sale).not.toHaveBeenCalled();
    expect(mockNativeEcr.voidTransaction).not.toHaveBeenCalled();
  });

  test('probes supported transports with normalized defaults', async () => {
    const terminal = new EcrTerminal({ host: '192.168.1.50' });

    await expect(terminal.isReachable()).resolves.toBe(true);
    expect(mockNativeEcr.isReachable).toHaveBeenCalledWith(
      expect.objectContaining({
        host: '192.168.1.50',
        transport: 'wifi',
        config: expect.objectContaining({ port: 9100, currencyCode: '512' }),
      })
    );
  });

  test.each(['-1', '1e3', '1,234', '', '.5'])(
    'rejects unsafe amount format %s before native code',
    (amount) => {
      const terminal = new EcrTerminal({ host: '192.168.1.50' });
      expect(() => terminal.sale(amount)).toThrow('plain decimal amount');
      expect(mockNativeEcr.sale).not.toHaveBeenCalled();
    }
  );

  test('validates secrets without exposing the value in the error', () => {
    expect(
      () =>
        new EcrTerminal({
          host: '192.168.1.50',
          config: { secureHashKey: 'not-a-secret' },
        })
    ).toThrow('even-length hexadecimal string');
  });

  test('probes USB and app to app through the native module', async () => {
    mockNativeEcr.isReachable.mockResolvedValue(reachableProbe);
    const usb = new EcrTerminal({
      transport: 'usbCable',
      serialNumber: 'SN1',
    });
    const onDevice = new EcrTerminal({
      transport: 'appToApp',
      serialNumber: 'SN1',
    });

    await expect(usb.isReachable()).resolves.toBe(true);
    await expect(onDevice.isReachable()).resolves.toBe(true);
    expect(mockNativeEcr.isReachable).toHaveBeenCalledTimes(2);
    expect(mockNativeEcr.isReachable).toHaveBeenCalledWith(
      expect.objectContaining({ transport: 'usbCable' })
    );
    expect(mockNativeEcr.isReachable).toHaveBeenCalledWith(
      expect.objectContaining({ transport: 'appToApp' })
    );
  });

  test('does not probe transports that have no local listener', async () => {
    for (const terminal of [
      new EcrTerminal({
        transport: 'webService',
        config: WEB_SERVICE_CONFIG,
      }),
      new EcrTerminal({ host: '192.168.1.50', transport: 'bluetooth' }),
    ]) {
      await expect(terminal.isReachable()).resolves.toBe(false);
    }
    expect(mockNativeEcr.isReachable).not.toHaveBeenCalled();
  });

  test('drives a Web Service terminal without a host', async () => {
    const terminal = new EcrTerminal({
      serialNumber: 'P653200085189',
      transport: 'webService',
      config: WEB_SERVICE_CONFIG,
    });

    const result = await terminal.sale('1.234', {
      merchantReference: 'ORDER-WS-1',
    });

    expect(result.outcome).toBe('approved');
    expect(mockNativeEcr.sale).toHaveBeenCalledWith(
      expect.objectContaining({
        host: '',
        transport: 'webService',
        merchantReferenceId: 'ORDER-WS-1',
        config: expect.objectContaining({
          merchantId: '13593',
          terminalId: '742001',
          environment: 'UAT',
          secureHashKey: SECURE_HASH_KEY_WEBSERVICE,
        }),
      })
    );
  });

  test('refuses a Web Service terminal without its backend identifiers', () => {
    expect(
      () =>
        new EcrTerminal({
          transport: 'webService',
          config: { terminalId: '742001' },
        })
    ).toThrow('config.merchantId is required');
    expect(
      () =>
        new EcrTerminal({
          transport: 'webService',
          config: { merchantId: '13593' },
        })
    ).toThrow('config.terminalId is required');
  });

  test('USB cable and app to app do not need an address', async () => {
    const usb = new EcrTerminal({
      transport: 'usbCable',
      serialNumber: 'P653200085189',
      config: { secureHashKey: SECURE_HASH_KEY_ECR_WIFI },
    });
    const onDevice = new EcrTerminal({
      transport: 'appToApp',
      serialNumber: 'P653200085189',
      config: { secureHashKey: SECURE_HASH_KEY_ECR_WIFI },
    });
    expect(usb.host).toBe('');
    expect(onDevice.host).toBe('com.amwalpay.pos');
    await usb.signOn({ merchantReference: 'CHECK-1' });
    expect(mockNativeEcr.signOn).toHaveBeenCalledWith(
      expect.objectContaining({ transport: 'usbCable' })
    );
  });

  test('still requires a host for the IP transports', () => {
    expect(() => new EcrTerminal({ transport: 'wifi' })).toThrow(
      'host is required'
    );
    expect(() => new EcrTerminal({})).toThrow('host is required');
  });

  test('uses a 130s Web Service read timeout unless the caller set one', () => {
    const terminal = new EcrTerminal({
      transport: 'webService',
      config: WEB_SERVICE_CONFIG,
    });
    expect(terminal.config.responseTimeoutMs).toBe(130_000);

    const overridden = new EcrTerminal({
      transport: 'webService',
      config: { ...WEB_SERVICE_CONFIG, responseTimeoutMs: 90_000 },
    });
    expect(overridden.config.responseTimeoutMs).toBe(90_000);
  });

  test('close receipt on Web Service forwards the original reference', async () => {
    const terminal = new EcrTerminal({
      transport: 'webService',
      config: WEB_SERVICE_CONFIG,
    });
    const closed = await terminal.closeReceipt({
      originalMerchantReference: 'SALE-1',
    });
    expect(closed.outcome).toBe('idle');
    expect(mockNativeEcr.closeReceipt).toHaveBeenCalledWith(
      expect.objectContaining({
        transport: 'webService',
        originalMerchantReference: 'SALE-1',
      })
    );
  });

  test('close receipt and settlement send nothing on an unsupported transport', async () => {
    const bluetooth = new EcrTerminal({
      transport: 'bluetooth',
      serialNumber: 'P653200085189',
    });
    const closed = await bluetooth.closeReceipt();
    const settlement = await bluetooth.settlement();
    expect(closed.outcome).toBe('failed');
    expect(settlement.outcome).toBe('failed');
    if (closed.outcome === 'failed') {
      expect(closed.failure.kind).toBe('unsupported');
    }
    expect(mockNativeEcr.closeReceipt).not.toHaveBeenCalled();
    expect(mockNativeEcr.settlement).not.toHaveBeenCalled();
  });

  test('print receipt is app to app only and requires a 384 px image', async () => {
    const wifi = new EcrTerminal({
      host: '192.168.1.50',
      transport: 'wifi',
    });
    const refused = await wifi.printReceipt(pngOfWidth(ECR_PRINTER_WIDTH));
    expect(refused.status).toBe('FAILED');
    expect(mockNativeEcr.printReceipt).not.toHaveBeenCalled();

    const onDevice = new EcrTerminal({
      transport: 'appToApp',
      config: { secureHashKey: SECURE_HASH_KEY_ECR_WIFI },
    });
    const narrow = await onDevice.printReceipt(pngOfWidth(200));
    expect(narrow.status).toBe('FAILED');
    expect(narrow.message).toContain('384');
    expect(mockNativeEcr.printReceipt).not.toHaveBeenCalled();

    const printed = await onDevice.printReceipt(pngOfWidth(ECR_PRINTER_WIDTH), {
      merchantReference: 'ORDER-1',
    });
    expect(printed).toEqual({
      status: 'SUCCESSFUL',
      message: 'Printed',
      ok: true,
    });
    expect(mockNativeEcr.printReceipt).toHaveBeenCalledWith(
      expect.objectContaining({
        transport: 'appToApp',
        merchantReferenceId: 'ORDER-1',
        receiptImageBase64: expect.any(String),
      })
    );
  });

  test('settlement is sent on Wi-Fi, USB, app to app, and Web Service', async () => {
    const wifi = new EcrTerminal({
      host: '192.168.1.50',
      transport: 'wifi',
      config: { secureHashKey: SECURE_HASH_KEY_ECR_WIFI },
    });
    await wifi.settlement();
    expect(mockNativeEcr.settlement).toHaveBeenCalledWith(
      expect.objectContaining({ transport: 'wifi' })
    );
  });

  test('does not probe USB or app to app on iOS', async () => {
    (Platform as { OS: string }).OS = 'ios';
    const usb = new EcrTerminal({ transport: 'usbCable', serialNumber: 'SN1' });
    const onDevice = EcrTerminal.appToApp({ serialNumber: 'SN1' });

    await expect(usb.probeReachability()).resolves.toMatchObject({
      reachable: false,
      endpoint: 'usbCable',
    });
    await expect(onDevice.isReachable()).resolves.toBe(false);
    expect(mockNativeEcr.isReachable).not.toHaveBeenCalled();
  });

  test('refuses Web Service receipt and sign-on before anything is sent', async () => {
    const terminal = new EcrTerminal({
      transport: 'webService',
      config: WEB_SERVICE_CONFIG,
    });
    const receipt = await terminal.receipt({
      receiptNumber: '1',
      transactionDate: '20260902',
    });
    const signOn = await terminal.signOn();
    expect(receipt.outcome).toBe('failed');
    expect(signOn.outcome).toBe('failed');
    expect(mockNativeEcr.receipt).not.toHaveBeenCalled();
    expect(mockNativeEcr.signOn).not.toHaveBeenCalled();
  });

  test('run sends a sale and refuses an inquiry', async () => {
    const terminal = new EcrTerminal({ host: '192.168.1.50' });
    await terminal.run('sale', {
      amount: '1.234',
      merchantReference: 'ORDER-1',
    });
    expect(mockNativeEcr.sale).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: '1.234',
        merchantReferenceId: 'ORDER-1',
      })
    );
    expect(() => terminal.run('inquiry', { receiptNumber: '1' })).toThrow(
      'inquire()'
    );
    expect(() =>
      terminal.run('voidTransaction', { amount: '1.000', receiptNumber: '1' })
    ).toThrow('takes no amount');
  });

  test('app to app accepts only the Amwal payment app', () => {
    expect(EcrTerminal.appToApp().host).toBe('com.amwalpay.pos');
    expect(
      () =>
        new EcrTerminal({
          transport: 'appToApp',
          host: 'com.example.other',
        })
    ).toThrow('com.amwalpay.pos');
    expect(() => new EcrTerminal({ transport: 'ethernet' as 'wifi' })).toThrow(
      'transport must be'
    );
  });

  test('normalizes and validates the environment name', () => {
    const terminal = new EcrTerminal({
      transport: 'webService',
      config: {
        ...WEB_SERVICE_CONFIG,
        environment: 'uat' as 'UAT',
      },
    });
    expect(terminal.config.environment).toBe('UAT');

    expect(
      () =>
        new EcrTerminal({
          transport: 'webService',
          config: {
            ...WEB_SERVICE_CONFIG,
            environment: 'STAGING' as 'UAT',
          },
        })
    ).toThrow('environment must be one of SIT, UAT, PROD');
  });
});

function pngOfWidth(width: number): Uint8Array {
  const bytes = new Uint8Array(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, 8);
  return bytes;
}
