/* eslint-disable @typescript-eslint/no-require-imports */
describe('config', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('loads config correctly when env is provided', () => {
    process.env.EXPO_PUBLIC_API_URL = 'https://api.test.com/api';
    process.env.EXPO_PUBLIC_APP_ENV = 'production';

    const { config } = require('../config');
    expect(config.apiUrl).toBe('https://api.test.com/api');
    expect(config.appEnv).toBe('production');
    expect(config.isProd).toBe(true);
    expect(config.isDev).toBe(false);
  });

  it('uses fallback apiUrl when EXPO_PUBLIC_API_URL is missing', () => {
    delete process.env.EXPO_PUBLIC_API_URL;
    process.env.EXPO_PUBLIC_APP_ENV = 'development';

    const { config } = require('../config');
    expect(config.apiUrl).toMatch(/^http:\/\/[^/]+:8000\/api$/);
  });

  it('replaces loopback EXPO_PUBLIC_API_URL host with Metro dev host in development', () => {
    const { NativeModules } = require('react-native');
    const prevSourceCode = NativeModules.SourceCode;
    NativeModules.SourceCode = { scriptURL: 'http://192.168.100.183:8081/index.bundle?platform=android' };
    try {
      process.env.EXPO_PUBLIC_API_URL = 'http://127.0.0.1:8000/api';
      process.env.EXPO_PUBLIC_APP_ENV = 'development';

      const { config } = require('../config');
      expect(config.apiUrl).toBe('http://192.168.100.183:8000/api');
    } finally {
      NativeModules.SourceCode = prevSourceCode;
    }
  });

  it('rejects production HTTP and missing native production configuration', () => {
    process.env.EXPO_PUBLIC_APP_ENV = 'production';
    process.env.EXPO_PUBLIC_API_URL = 'http://api.test/api';
    expect(() => require('../config')).toThrow('HTTPS');
    jest.resetModules(); delete process.env.EXPO_PUBLIC_API_URL;
    expect(() => require('../config')).toThrow('HTTPS');
  });

});
