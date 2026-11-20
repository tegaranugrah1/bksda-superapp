/* eslint-disable @typescript-eslint/no-require-imports */
import React from 'react';
import { Platform } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import App from '../../App';

const actionListeners: ((event: any) => void)[] = [];

jest.mock('@react-navigation/native', () => {
  const React = require('react');
  return {
    NavigationContainer: ({ children }: { children: React.ReactNode }) =>
      React.createElement('NavigationContainerMock', { testID: 'navigation-container' }, children),
    useNavigationContainerRef: () => ({
      addListener: jest.fn((event: string, cb: (payload: any) => void) => {
        if (event === '__unsafe_action__') actionListeners.push(cb);
        return () => {};
      }),
    }),
  };
});

jest.mock('@/features/auth/AuthProvider', () => {
  const React = require('react');
  return {
    AuthProvider: ({ children }: { children: React.ReactNode }) =>
      React.createElement('AuthProviderMock', { testID: 'auth-provider' }, children),
  };
});

jest.mock('@/navigation', () => {
  const React = require('react');
  return function RootNavigationMock() {
    return React.createElement('RootNavigationMock', { testID: 'root-navigation' });
  };
});

describe('App', () => {
  beforeEach(() => {
    actionListeners.length = 0;
  });

  it('renders the authenticated navigation shell instead of the Expo template', () => {
    let tree!: renderer.ReactTestRenderer;

    act(() => {
      tree = renderer.create(<App />);
    });

    expect(tree.root.findByProps({ testID: 'auth-provider' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'navigation-container' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'root-navigation' })).toBeTruthy();
    expect(JSON.stringify(tree.toJSON())).not.toContain('Open up App.tsx to start working on your app');
    act(() => tree.unmount());
  });

  it('blurs active DOM element on web navigation actions before screen aria-hidden updates', () => {
    const originalOs = Platform.OS;
    const originalDoc = (globalThis as any).document;
    const blurMock = jest.fn();
    Platform.OS = 'web';
    (globalThis as any).document = { activeElement: { blur: blurMock }, body: {} };

    let tree!: renderer.ReactTestRenderer;
    try {
      act(() => {
        tree = renderer.create(<App />);
      });
      expect(actionListeners).toHaveLength(1);

      actionListeners[0]({ data: { noop: true, action: { type: 'NAVIGATE' } } });
      expect(blurMock).not.toHaveBeenCalled();

      actionListeners[0]({ data: { noop: false, action: { type: 'SET_PARAMS' } } });
      expect(blurMock).not.toHaveBeenCalled();

      actionListeners[0]({ data: { noop: false, action: { type: 'NAVIGATE' } } });
      expect(blurMock).toHaveBeenCalledTimes(1);

      act(() => tree.unmount());
    } finally {
      Platform.OS = originalOs;
      (globalThis as any).document = originalDoc;
    }
  });
});
