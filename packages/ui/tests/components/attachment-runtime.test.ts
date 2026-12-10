import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, type PropType } from 'vue';
import {
  ElMessage,
  ElMessageBox,
  type UploadFile,
  type UploadProps,
  type UploadRequestOptions,
  type UploadUserFile
} from 'element-plus';
import XAttachment from '../../src/components/attachment/Attachment.vue';
import type {
  AttachmentProps,
  AttachmentUploader
} from '../../src/components/attachment/types';

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  vi.restoreAllMocks();
});

const Upload = defineComponent({
  name: 'ElUpload',
  inheritAttrs: false,
  props: {
    fileList: Array as PropType<UploadUserFile[]>,
    httpRequest: Function as PropType<
      (options: Pick<UploadRequestOptions, 'file'>) => Promise<unknown>
    >,
    onChange: Function as PropType<UploadProps['onChange']>
  },
  emits: ['update:fileList'],
  setup(props, { slots }) {
    return () =>
      h('div', [
        slots.default?.(),
        props.fileList?.map((file) => slots.file?.({ file }))
      ]);
  }
});

const ImageViewer = defineComponent({
  name: 'ElImageViewer',
  props: { urlList: Array, initialIndex: Number },
  emits: ['close'],
  render: () => h('div')
});

const photo = { uid: 1, name: 'one.png', url: '/files/one.png' };
const pdf = { uid: 2, name: 'manual.pdf', url: '/files/manual.pdf' };
const secondPhoto = { uid: 3, name: 'two.jpg', url: '/files/two.jpg' };

function mountAttachment(props: Partial<AttachmentProps>) {
  const wrapper = mount(XAttachment, {
    props,
    global: {
      stubs: { ElUpload: Upload, ElImageViewer: ImageViewer },
      directives: { loading: {} }
    }
  });
  cleanups.push(() => wrapper.unmount());
  return { wrapper, upload: wrapper.getComponent(Upload) };
}

describe('XAttachment 文件操作', () => {
  it('同步单选、多选和点击事件', async () => {
    const { wrapper } = mountAttachment({
      modelValue: [photo, pdf],
      selectValue: [photo],
      clickable: true,
      selectable: true,
      multiple: true
    });
    const [image, documentFile] = wrapper.findAll('.x-attachment__item');
    expect(image.classes()).toContain('is-selected');

    await documentFile.trigger('click');
    expect(wrapper.emitted('click')?.[0]).toMatchObject([
      { ...pdf, type: 'pdf' }
    ]);
    expect(wrapper.emitted('update:selectValue')?.[0]).toMatchObject([
      [photo, pdf]
    ]);
    expect(documentFile.classes()).toContain('is-selected');

    await wrapper.setProps({ multiple: false, selectValue: photo });
    await documentFile.trigger('click');
    expect(wrapper.emitted('update:selectValue')?.[1]).toMatchObject([pdf]);
    expect(image.classes()).not.toContain('is-selected');

    await documentFile.trigger('click');
    expect(wrapper.findAll('.is-selected')).toHaveLength(0);
    expect(wrapper.emitted('update:selectValue')?.[2]).toEqual([undefined]);
  });

  it('拒绝超限文件，清理失败上传，并在完成后提交格式化值', async () => {
    const oversized = Object.assign(
      new File([new Uint8Array(1025)], 'large.pdf'),
      { uid: 7 }
    );
    const failed = Object.assign(new File(['x'], 'failed.pdf'), { uid: 8 });
    const valid = Object.assign(new File(['ok'], 'valid.pdf'), { uid: 9 });
    const uploader = vi
      .fn<AttachmentUploader>()
      .mockRejectedValueOnce(new Error('上传失败'))
      .mockResolvedValueOnce('/uploaded/valid.pdf');
    const valueFormatter = vi.fn(async (files: UploadUserFile[]) =>
      files.map(({ name, url }) => ({ name, url: url ?? '' }))
    );
    const error = vi
      .spyOn(ElMessage, 'error')
      .mockReturnValue({ close: vi.fn() });
    const { wrapper, upload } = mountAttachment({
      modelValue: [oversized, failed, valid].map((file) => ({
        uid: file.uid,
        name: file.name,
        url: `/pending/${file.name}`
      })),
      limitSize: '1K',
      uploader,
      valueFormatter
    });
    const request = upload.props('httpRequest')!;

    await expect(request({ file: oversized })).resolves.toBeUndefined();
    expect(uploader).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledWith({ message: '上传文件不可超过1K' });

    await expect(request({ file: failed })).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledWith({ message: '文件failed.pdf上传失败。' });
    expect(wrapper.vm.fileList.map((file) => file.uid)).toEqual([valid.uid]);
    const response = await request({ file: valid });
    expect(response).toEqual({ url: '/uploaded/valid.pdf' });
    expect(uploader.mock.calls.map(([file]) => file.name)).toEqual([
      'failed.pdf',
      'valid.pdf'
    ]);

    const uploading: UploadFile = {
      uid: valid.uid,
      name: valid.name,
      status: 'uploading',
      url: '/pending/valid.pdf'
    };
    await upload.props('onChange')?.(uploading, [uploading]);
    expect(wrapper.emitted('change')).toBeUndefined();

    const uploaded: UploadFile = { ...uploading, status: 'success', response };
    upload.vm.$emit('update:fileList', [uploaded]);
    await flushPromises();
    await upload.props('onChange')?.(uploaded, [uploaded]);
    expect(wrapper.emitted('change')?.[0]).toMatchObject([
      [{ name: valid.name, url: '/uploaded/valid.pdf', type: 'pdf' }]
    ]);
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([
      [{ name: valid.name, url: '/uploaded/valid.pdf' }]
    ]);
    expect(valueFormatter).toHaveBeenCalledOnce();
  });

  it('取消删除保留文件，确认后同步列表与选中状态', async () => {
    const confirmed = 'confirm' as Awaited<
      ReturnType<typeof ElMessageBox.confirm>
    >;
    const confirm = vi
      .spyOn(ElMessageBox, 'confirm')
      .mockRejectedValueOnce(new Error('取消'))
      .mockResolvedValueOnce(confirmed);
    const { wrapper } = mountAttachment({
      modelValue: [photo, pdf],
      selectValue: photo,
      downloadable: false
    });
    const remove = () =>
      wrapper.get('.el-upload-list__item-delete').trigger('click');

    await remove();
    await flushPromises();
    expect(wrapper.findAll('.x-attachment__item')).toHaveLength(2);
    expect(wrapper.emitted('remove')).toBeUndefined();

    await remove();
    await flushPromises();
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(wrapper.emitted('remove')).toMatchObject([[photo]]);
    expect(wrapper.emitted('update:modelValue')?.[0]).toMatchObject([[pdf]]);
    expect(wrapper.vm.selections).toEqual([]);
  });

  it('图片预览保留当前图片位置，其他文件交给自定义预览和下载', async () => {
    const previewer = vi.fn();
    const downloader = vi.fn();
    const { wrapper } = mountAttachment({
      modelValue: [photo, pdf, secondPhoto],
      previewer,
      downloader,
      removable: false
    });
    const items = wrapper.findAll('.x-attachment__item');

    await items[2].get('.el-upload-list__item-preview').trigger('click');
    const viewer = wrapper.getComponent(ImageViewer);
    expect(viewer.props('urlList')).toEqual([photo.url, secondPhoto.url]);
    expect(viewer.props('initialIndex')).toBe(1);
    viewer.vm.$emit('close');
    await flushPromises();
    expect(wrapper.findComponent(ImageViewer).exists()).toBe(false);

    await items[1].get('.el-upload-list__item-preview').trigger('click');
    expect(previewer).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining(pdf)
    );
    await items[1].get('.el-upload-list__item-delete').trigger('click');
    expect(downloader).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining(pdf)
    );
    expect(wrapper.emitted('download')).toMatchObject([[pdf]]);
  });
});
