import { afterEach, describe, expect, it, vi } from 'vitest';
import { alert, loading, notify } from '../src';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('UniApp 交互提示', () => {
  it('使用 UniApp 原生加载提示和弹窗', async () => {
    const modalResult = { confirm: true };
    const uni = {
      showLoading: vi.fn(),
      hideLoading: vi.fn(),
      showModal: vi.fn().mockResolvedValue(modalResult)
    };
    vi.stubGlobal('uni', uni);

    const pending = loading();
    expect(uni.showLoading).toHaveBeenCalledExactlyOnceWith({
      title: '加载中...',
      mask: true
    });
    pending.close();
    expect(uni.hideLoading).toHaveBeenCalledOnce();

    await expect(notify('订单已提交', '提示')).resolves.toBe(modalResult);
    expect(uni.showModal).toHaveBeenNthCalledWith(1, {
      title: '提示',
      content: '订单已提交',
      showCancel: false
    });
    await expect(alert('已保存')).resolves.toBe(modalResult);
    expect(uni.showModal).toHaveBeenNthCalledWith(2, {
      title: '',
      content: '已保存',
      showCancel: false
    });
  });

  it('浏览器预览使用 window.alert 作为回退', async () => {
    vi.stubGlobal('uni', undefined);
    const showAlert = vi.spyOn(window, 'alert').mockImplementation(() => {});

    await expect(notify('预览提示')).resolves.toBe(true);

    expect(showAlert).toHaveBeenCalledExactlyOnceWith('预览提示');
  });
});
