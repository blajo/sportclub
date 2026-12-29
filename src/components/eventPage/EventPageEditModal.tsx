import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { AutoComplete, Button, Form, Input, message, Space } from 'antd';
import { ClassicEditor } from 'ckeditor5';
import { observer } from 'mobx-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { styled } from 'styled-components';
import { descriptionHtml, eventorResultUrl, IEventLink, IEventPage, isValidSection } from '../../utils/eventPageHelper';
import { fileAsBase64, getFileType } from '../../utils/fileHelper';
import { errorRequiredField, IFile } from '../../utils/formHelper';
import { useMobxStore } from '../../utils/mobxStore';
import { INewsFileRequest } from '../../utils/requestInterfaces';
import { safeHref } from '../../utils/simpleHtml';
import FormItem from '../formItems/FormItem';
import UploadDragger from '../formItems/UploadDragger';
import CustomCKEditor from '../htmlEditor/CustomCKEditor';
import { ScrollBodyModal } from '../styled/ScrollBodyModal';
import SectionSelect from './SectionSelect';
import { useEventMapApi } from './useEventMapApi';

/** The same as in php/include/eventmap.php */
const maxFileSize = 10000000;
const fileTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf'];

const LinkRow = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) auto;
  gap: 8px;
  margin-bottom: 6px;
`;
const CaptionRow = styled.label`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
  gap: 8px;
  align-items: center;
  margin-bottom: 6px;
  > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;
const Heading = styled.div`
  font-size: 11px;
  margin: 10px 0 4px 0;
`;

interface IEventPageForm {
  menuPath?: string;
  place?: string;
  links?: Partial<IEventLink>[];
  files?: IFile[];
}

interface IEventPageEditModalProps {
  event: IEventPage;
  onClose: () => void;
  onSaved: (event: IEventPage) => void;
}

/** The section, place, text, links and images of an event. The name and date come from Eventor or the event map. */
const EventPageEditModal = observer(({ event, onClose, onSaved }: IEventPageEditModalProps) => {
  const { t } = useTranslation();
  const { clubModel } = useMobxStore();
  const { save } = useEventMapApi();
  const [form] = Form.useForm<IEventPageForm>();
  const [saving, setSaving] = useState(false);
  const [editor, setEditor] = useState<ClassicEditor>();
  const [initialDescription] = useState(() => descriptionHtml(event.description));
  const [files, setFiles] = useState<{ uid: string; name: string }[]>(
    event.files.map(file => ({ uid: file.fileId.toString(), name: file.fileName ?? '' }))
  );
  const [captions, setCaptions] = useState<Record<string, string>>(
    Object.fromEntries(event.files.map(file => [file.fileId.toString(), file.caption]))
  );

  const onOk = async () => {
    if (!editor) return;
    let values: IEventPageForm;
    try {
      values = await form.validateFields();
    } catch {
      // The form shows what is wrong
      return;
    }
    setSaving(true);
    try {
      const iFiles: (INewsFileRequest & { caption: string })[] = [];
      for (const file of values.files ?? []) {
        const caption = captions[file.uid]?.trim() ?? '';
        iFiles.push(
          file.isOriginalFile
            ? { iFileID: parseInt(file.uid), caption }
            : {
                iFileID: -1,
                iFileData: await fileAsBase64(file.originFileObj),
                iMimeType: getFileType(file),
                iFileSize: file.size,
                iFileName: file.name,
                caption
              }
        );
      }
      const saved = await save<IEventPage>({
        iType: 'PAGE',
        eventId: event.eventId,
        source: event.source,
        menuPath: values.menuPath?.trim() ?? '',
        place: values.place ?? '',
        description: editor.getData(),
        links: values.links ?? [],
        iFiles
      });
      message.success(t('eventPage.Saved'));
      if (saved) onSaved(saved);
    } catch (e) {
      message.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const eventorUrl = event.source === 'eventor' ? clubModel.eventor?.url : undefined;

  return (
    <ScrollBodyModal
      open
      closable={false}
      maskClosable={false}
      // The dialogs of the editor (a link, ...) are outside the modal, they would lose the focus to it
      focusable={{ trap: false }}
      title={`${t('eventPage.EditTitle')}: ${event.name}`}
      width={800}
      style={{ top: 40 }}
      okText={t('common.Save')}
      cancelText={t('common.Cancel')}
      okButtonProps={{ loading: saving, disabled: !editor }}
      cancelButtonProps={{ disabled: saving }}
      onOk={onOk}
      onCancel={onClose}
    >
      <Form<IEventPageForm>
        form={form}
        layout="vertical"
        initialValues={{
          menuPath: event.menuPath ?? '',
          place: event.place ?? '',
          links: event.links,
          files: event.files.map(file => ({
            uid: file.fileId.toString(),
            name: file.fileName,
            type: file.fileType,
            size: file.fileSize,
            status: 'done',
            isOriginalFile: true,
            url: clubModel.attachmentUrl + file.fileId,
            thumbUrl: file.imageWidth && file.imageHeight ? clubModel.attachmentUrl + file.fileId : undefined
          }))
        }}
      >
        <FormItem
          name="menuPath"
          label={t('eventPage.Section')}
          extra={t('eventPage.SectionInfo')}
          rules={[
            {
              validator: (_, value?: string) =>
                !value?.trim() || isValidSection(value.trim())
                  ? Promise.resolve()
                  : Promise.reject(new Error(t('eventPage.SectionFormat')))
            },
            { max: 255 }
          ]}
        >
          <SectionSelect />
        </FormItem>
        <FormItem name="place" label={t('eventPage.Place')} rules={[{ max: 255 }]}>
          <Input />
        </FormItem>
        <FormItem label={t('eventPage.Text')}>
          <CustomCKEditor isReadOnly={false} data={initialDescription} onReady={setEditor} />
        </FormItem>

        <Heading>{t('eventPage.Links')}</Heading>
        <Form.List name="links">
          {(fields, { add, remove }) => (
            <>
              {fields.map(field => (
                <LinkRow key={field.key}>
                  <FormItem
                    name={[field.name, 'name']}
                    rules={[{ required: true, message: errorRequiredField(t, 'eventPage.LinkName') }, { max: 100 }]}
                  >
                    <AutoComplete
                      options={[
                        t('eventPage.Results'),
                        t('eventPage.SplitTimes'),
                        'Livelox',
                        t('eventPage.Standings')
                      ].map(value => ({ value }))}
                      placeholder={t('eventPage.LinkName')}
                      aria-label={t('eventPage.LinkName')}
                    />
                  </FormItem>
                  <FormItem
                    name={[field.name, 'url']}
                    rules={[
                      {
                        validator: (_, value?: string) =>
                          /^(https?:\/\/|\/)/i.test(value?.trim() ?? '') && safeHref(value)
                            ? Promise.resolve()
                            : Promise.reject(new Error(t('eventPage.LinkFormat')))
                      },
                      { max: 1000 }
                    ]}
                  >
                    <Input placeholder={t('eventPage.LinkUrl')} aria-label={t('eventPage.LinkUrl')} />
                  </FormItem>
                  <Button
                    icon={<DeleteOutlined />}
                    aria-label={t('common.Delete')}
                    onClick={() => remove(field.name)}
                  />
                </LinkRow>
              ))}
              <Space wrap>
                <Button size="small" icon={<PlusOutlined />} onClick={() => add({ name: '', url: '' })}>
                  {t('eventPage.AddLink')}
                </Button>
                {eventorUrl ? (
                  <Button
                    size="small"
                    icon={<PlusOutlined />}
                    onClick={() =>
                      add({ name: t('eventPage.Results'), url: eventorResultUrl(eventorUrl, event.eventId) })
                    }
                  >
                    {t('eventPage.AddEventorResults')}
                  </Button>
                ) : null}
              </Space>
            </>
          )}
        </Form.List>

        <div style={{ margin: '16px 0 8px 0' }}>
          <UploadDragger
            form={form}
            fieldName="files"
            maxByteSize={maxFileSize}
            multiple={true}
            allowedFileTypes={fileTypes}
            label={t('eventPage.Images')}
            extra={t('eventPage.ImagesInfo')}
            onChange={async fileList => setFiles(fileList.map(({ uid, name }) => ({ uid, name })))}
          />
        </div>
        {files.length > 0 ? <Heading>{t('eventPage.Caption')}</Heading> : null}
        {files.map(file => (
          <CaptionRow key={file.uid}>
            <span title={file.name}>{file.name}</span>
            <Input
              value={captions[file.uid] ?? ''}
              maxLength={255}
              onChange={e => setCaptions(old => ({ ...old, [file.uid]: e.target.value }))}
            />
          </CaptionRow>
        ))}
      </Form>
    </ScrollBodyModal>
  );
});

export default EventPageEditModal;
