// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
const studio = vi.hoisted(() => ({ activeWorkspaceId: 'test-a' }));
vi.mock('@/lib/context/StudioContext', () => ({ useStudio: () => studio }));
vi.mock('next/link', () => ({ default: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) => React.createElement('a', props, children) }));
import MobileTagDictionaryScreen from '@/components/mobile/gallery/MobileTagDictionaryScreen';
import { chooseBrowserWorkspace } from '@/lib/workspaces/client';
let fetchMock: ReturnType<typeof vi.fn>;
const tag = { id: 'synthetic-1', name: 'Blue circle', description: 'Synthetic shape', source: 'visual', enabled: true, revision: 1 };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const mount = () => render(React.createElement(MobileTagDictionaryScreen));
beforeEach(() => {
  studio.activeWorkspaceId = 'test-a'; chooseBrowserWorkspace('test-a');
  fetchMock = vi.fn().mockResolvedValue(json({ success: true, tags: [] })); vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const ready = async () => { await screen.findByText('No tags yet. Add your first tag.'); };

describe('mobile tag dictionary with synthetic responses', () => {
  it('loads the workspace dictionary without any gallery/media requests', async () => {
    mount(); await ready();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/tag-dictionary');
    expect(new Headers(fetchMock.mock.calls[0][1].headers).get('x-workspace-id')).toBe('test-a');
    expect(screen.getByRole('link', { name: 'Back to gallery' })).toHaveAttribute('href', '/m/gallery');
  });
  it('creates a tag with description and evidence source and closes the saved form', async () => {
    mount(); await ready(); fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Blue circle' } });
    fireEvent.change(screen.getByLabelText('Description (optional)'), { target: { value: 'Synthetic shape' } });
    fireEvent.change(screen.getByLabelText('Evidence source'), { target: { value: 'both' } });
    fetchMock.mockResolvedValueOnce(json({ success: true, tag: { ...tag, source: 'both' } }, 201));
    fireEvent.click(screen.getByRole('button', { name: 'Save tag' }));
    await screen.findByText('Tag added.');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ name: 'Blue circle', description: 'Synthetic shape', source: 'both', enabled: true });
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
  });
  it('edits with the current revision and retains values on a failed save', async () => {
    fetchMock.mockResolvedValueOnce(json({ success: true, tags: [tag] })); mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Updated circle' } });
    fetchMock.mockResolvedValueOnce(json({ success: false, code: 'REVISION_CONFLICT', error: 'PRIVATE_RESPONSE_MARKER' }, 409));
    fireEvent.click(screen.getByRole('button', { name: 'Save tag' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('changed elsewhere');
    expect(screen.getByLabelText('Name')).toHaveValue('Updated circle');
    expect(screen.queryByText('PRIVATE_RESPONSE_MARKER')).not.toBeInTheDocument();
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).revision).toBe(1);
    fetchMock.mockResolvedValueOnce(json({ success: true, tags: [{ ...tag, revision: 2 }] }));
    fireEvent.click(screen.getByRole('button', { name: 'Reload dictionary' }));
    await waitFor(() => expect(screen.queryByRole('form')).not.toBeInTheDocument());
  });
  it('disables and re-enables without deleting the definition', async () => {
    fetchMock.mockResolvedValueOnce(json({ success: true, tags: [tag] })); mount();
    fetchMock.mockResolvedValueOnce(json({ success: true, tag: { ...tag, enabled: false, revision: 2 } }));
    fireEvent.click(await screen.findByRole('button', { name: 'Disable' }));
    const enable = await screen.findByRole('button', { name: 'Enable' });
    fetchMock.mockResolvedValueOnce(json({ success: true, tag: { ...tag, enabled: true, revision: 3 } }));
    fireEvent.click(enable); await screen.findByRole('button', { name: 'Disable' });
    expect(fetchMock.mock.calls.slice(1).map(call => call[1].method)).toEqual(['PATCH', 'PATCH']);
    expect(JSON.parse(fetchMock.mock.calls[2][1].body).revision).toBe(2);
  });
  it('filters by name/description and active state', async () => {
    fetchMock.mockResolvedValueOnce(json({ success: true, tags: [tag, { ...tag, id: 'synthetic-2', name: 'Square', description: 'Four sides', enabled: false }] })); mount();
    await screen.findByText('Blue circle');
    fireEvent.change(screen.getByLabelText('Tag status'), { target: { value: 'disabled' } });
    expect(screen.queryByText('Blue circle')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search dictionary'), { target: { value: 'Four sides' } });
    expect(within(screen.getByRole('list', { name: 'Tag definitions' })).getByText('Square')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search dictionary'), { target: { value: 'missing' } });
    expect(screen.getByText('No matching tags.')).toBeInTheDocument();
  });
  it('clears content and unsaved form immediately on a workspace switch', async () => {
    fetchMock.mockResolvedValueOnce(json({ success: true, tags: [tag] })); const view = mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    studio.activeWorkspaceId = 'test-b'; chooseBrowserWorkspace('test-b');
    fetchMock.mockResolvedValueOnce(json({ success: true, tags: [] }));
    view.rerender(React.createElement(MobileTagDictionaryScreen)); await ready();
    expect(screen.queryByText('Blue circle')).not.toBeInTheDocument(); expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(new Headers(fetchMock.mock.calls[1][1].headers).get('x-workspace-id')).toBe('test-b');
  });
  it('discards late responses from the previous workspace', async () => {
    let resolve!: (value: Response) => void;
    fetchMock.mockReturnValueOnce(new Promise<Response>(done => { resolve = done; })); const view = mount();
    studio.activeWorkspaceId = 'test-b'; chooseBrowserWorkspace('test-b');
    fetchMock.mockResolvedValueOnce(json({ success: true, tags: [] })); view.rerender(React.createElement(MobileTagDictionaryScreen));
    await ready(); resolve(json({ success: true, tags: [tag] }));
    await waitFor(() => expect(screen.queryByText('Blue circle')).not.toBeInTheDocument());
  });
  it('offers retry on load failure and never displays raw server errors', async () => {
    fetchMock.mockResolvedValueOnce(json({ success: false, error: 'PRIVATE_RESPONSE_MARKER' }, 500)); mount();
    expect(await screen.findByRole('alert')).toHaveTextContent('unavailable');
    expect(screen.queryByText('PRIVATE_RESPONSE_MARKER')).not.toBeInTheDocument();
    fetchMock.mockResolvedValueOnce(json({ success: true, tags: [] }));
    fireEvent.click(screen.getByRole('button', { name: 'Reload dictionary' })); await ready();
  });
  it('cancels a draft without sending a mutation', async () => {
    mount(); await ready(); fireEvent.click(screen.getByRole('button', { name: 'Add tag' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Discard this' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
