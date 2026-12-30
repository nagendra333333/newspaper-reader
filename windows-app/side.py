from PIL import Image
im=Image.new('RGB',(164*2,314*2),(255,223,61)); ic=Image.open('icon.png').resize((200,200),Image.LANCZOS); im.paste(ic,(64,214),ic); im.resize((164,314),Image.LANCZOS).save('side.bmp')
